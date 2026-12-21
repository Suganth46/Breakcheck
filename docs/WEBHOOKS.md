# Owner notification webhook

For the default JSON format, set `BREAKCHECK_OWNER_WEBHOOK_URL` to an HTTPS endpoint and set
`BREAKCHECK_WEBHOOK_SECRET` to a random secret of at least 32 bytes (generate with
`openssl rand -hex 32`). Configure the same secret at the receiver. Docker Compose
passes both variables from its environment. A URL without a valid secret sends
nothing and returns `notifications.status: failed` with `invalid_configuration`.

Comparisons respond immediately after saving with `notifications.status: queued`
when an event is eligible. Network delivery starts after the response finishes.
The event's `owners` array groups affected clients and breaking changes by owner
contact. A 2xx response acknowledges receipt, not downstream notification delivery.
Missing configuration returns `not_configured`; no affected owners returns
`not_needed`.

Each attempt has a five-second timeout. Failures (including non-2xx responses)
are retried after one second and then five seconds, for at most three attempts.
Redirects are rejected. Structured `breakcheck.webhook.delivery` server logs record
comparison ID, attempt number, `retrying`/`sent`/`failed`, and a sanitized reason.
They never include secrets, owner contacts, endpoint URLs, or response bodies.
The UI reports queued delivery; final results are available in server logs.

Delivery runs in memory, not a durable outbox. Restarts can lose pending events;
there is no automatic recovery or manual replay endpoint. Retain server logs to
keep delivery records. No database migration is required for webhook delivery.

For Slack, set `BREAKCHECK_WEBHOOK_FORMAT=slack`, use the incoming webhook URL
as `BREAKCHECK_OWNER_WEBHOOK_URL` and set `BREAKCHECK_DASHBOARD_URL` to your HTTPS
dashboard origin. Slack authenticates with the private URL. It gets counts,
up to five changes and an authenticated report link. Retries may duplicate
messages. The default `json` format retains signed owner details and retries.

## Verify webhook signatures

Headers are `X-BreakCheck-Timestamp` (Unix seconds) and
`X-BreakCheck-Signature` (`sha256=` followed by a lowercase hex digest).
The HMAC-SHA256 input is the timestamp, a literal `.`, then the **exact raw JSON
body bytes**, using the configured secret as a UTF-8 string. Do not parse and
reserialize JSON before verifying. Reject timestamps more than five minutes from
your server clock and compare signatures in constant time. For Node.js:

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifyWebhook(rawBody, timestamp, signature, secret) {
  if (!Buffer.isBuffer(rawBody) || typeof secret !== 'string' || !secret
      || !/^[0-9]{1,12}$/.test(timestamp ?? '')
      || !/^sha256=[a-f0-9]{64}$/.test(signature ?? '')) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', secret)
    .update(timestamp).update('.').update(rawBody).digest();
  const received = Buffer.from(signature.slice(7), 'hex');
  return timingSafeEqual(expected, received);
}
```

For Express, capture the body with `express.raw({ type: 'application/json',
limit: '2mb' })` on the receiver route **before** any JSON parser, verify it, then
parse the authenticated JSON. Persist the authenticated `comparison_id` (scoped
to the sending BreakCheck deployment) for deduplication before delivering owner
notifications. `Idempotency-Key` is stable (`breakcheck-comparison-<id>`) across
retries, but derive identity from the signed body rather than trusting that
unsigned header. Retry timestamps/signatures change; the JSON body stays the
same. Timestamp checks limit replay age, while persisted deduplication prevents
replays within the accepted window. Keep clocks synchronized and the secret
private; anyone with it can produce valid events.
