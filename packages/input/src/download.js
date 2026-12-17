import { lookup } from 'node:dns/promises';
import { get as httpGet } from 'node:http';
import { get } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { maxSpecBytes } from '@breakcheck/input';

export class MissingBaseline extends Error {}
class DownloadError extends Error {}

export async function readLimited(stream, limit = maxSpecBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw new DownloadError('Baseline exceeds the download size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function publicAddress(address) {
  const ip = ipaddr.parse(address);
  if (ip.range() !== 'unicast') return false;
  // Only globally routable IPv6, excluding transition and mapped addresses.
  return ip.kind() === 'ipv4' || ip.match(ipaddr.parse('2000::'), 3);
}

function request(url, options) {
  return new Promise((resolve, reject) => {
    const fetchUrl = url.protocol === 'http:' ? httpGet : get;
    fetchUrl(url, options, resolve).on('error', reject);
  });
}

function target(value, base, allowHttp) {
  const url = URL.parse(value, base);
  if (!url || (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) || url.username || url.password) {
    throw new DownloadError('Baseline requires an HTTPS URL without embedded credentials.');
  }
  return url;
}

// Resolve once per hop. Keep the hostname for TLS but connect only to a checked IP.
async function fetchHop(url, headers, signal, resolve, send) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(host);
  const records = family ? [{ address: host, family }] : await resolve(host, { all: true });
  if (!records.length || records.some(record => !publicAddress(record.address))) {
    throw new DownloadError('Baseline URL must resolve only to public addresses.');
  }
  signal.throwIfAborted();
  const pinned = records.find(record => record.family === 4) ?? records[0];
  return send(url, {
    headers, signal, agent: false, family: pinned.family,
    lookup: (_host, _options, done) => done(null, pinned.address, pinned.family),
  });
}

export async function download(value, options = {}) {
  const signal = options.signal ?? AbortSignal.timeout(20000);
  // DNS lookups do not support AbortSignal. Bound the entire redirect chain too.
  let abort;
  const deadline = new Promise((_, reject) => {
    abort = () => reject(new DownloadError('Baseline download timed out.'));
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    signal.throwIfAborted();
    return await Promise.race([followRedirects(value, options, signal), deadline]);
  } catch (error) {
    if (signal.aborted) throw new DownloadError('Baseline download timed out.');
    if (error instanceof DownloadError) throw error;
    // Network errors can contain signed URLs or other credentials.
    throw new DownloadError('Could not download baseline. Check DNS, TLS and network access.');
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

async function followRedirects(value, {
  token, allowHttp = false, accept = '*/*', limit = maxSpecBytes, resolve = lookup, send = request,
}, signal) {
  let url = target(value, undefined, allowHttp);
  const headers = { 'User-Agent': 'BreakCheck', Accept: accept };
  if (token && url.origin === 'https://api.github.com') headers.Authorization = `Bearer ${token}`;

  for (let hop = 0; hop <= 3; hop++) {
    let response;
    try {
      response = await fetchHop(url, { ...headers }, signal, resolve, send);
      const { statusCode, headers: metadata } = response;
      if ([301, 302, 303, 307, 308].includes(statusCode) && metadata.location) {
        delete headers.Authorization;
        url = target(metadata.location, url, allowHttp);
        continue;
      }
      if (statusCode !== 200) {
        throw Object.assign(new DownloadError(`Baseline download failed with HTTP ${statusCode}.`), { status: statusCode });
      }
      if (Number(metadata['content-length']) > limit) throw new DownloadError('Baseline exceeds the download size limit.');
      return await readLimited(response, limit);
    } finally {
      response?.destroy();
    }
  }
  throw new DownloadError('Baseline download exceeded three redirects.');
}
