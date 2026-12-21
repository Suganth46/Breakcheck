import assert from 'node:assert/strict';
import test from 'node:test';
import { releaseImage } from './release-images.mjs';

test('recover from an interrupted push without replacing an existing tag', async () => {
  const registry = new Map();
  const local = new Map();
  const pushes = [];
  let denied = true;
  const digest = 'sha256:' + 'a'.repeat(64);
  function mock(command, ...args) {
    const ref = args.at(-1);
    if (command === 'build') local.set(args[args.indexOf('-t') + 1], ref + ' abc');
    if (command === 'tag') local.set(ref, args[0] + ' abc');
    if (command === 'image') return local.get(ref);
    if (command === 'pull') {
      if (!registry.has(ref)) throw new Error('manifest unknown');
      local.set(ref, registry.get(ref));
      return 'Digest: ' + digest;
    }
    if (command === 'push') {
      pushes.push(ref);
      if (denied && ref === 'client:v3') throw new Error('permission denied');
      registry.set(ref, local.get(ref));
    }
  }
  const step = (phase, image) => releaseImage(phase, { image, tag:'v3', commit:'abc', build:[image] }, mock);
  async function publish() {
    for (const image of ['api','client']) await step('prepare', image);
    for (const image of ['api','client']) assert.equal(await step('publish', image), image + '@' + digest);
  }
  await assert.rejects(publish(), /denied/);
  denied = false;
  local.clear();
  await publish();
  await publish();
  registry.set('api:v3', 'different abc');
  await assert.rejects(step('publish','api'), /differs/);
  registry.set('api:v3', 'api unrelated');
  await assert.rejects(step('prepare','api'), /conflicting/);
  assert.deepEqual(pushes, ['api:v3','client:v3','client:v3']);
});

test('only transient registry failures retry and attempts are bounded', async () => {
  let calls = 0;
  const fail = () => { calls++; throw new Error('503 unavailable'); };
  await assert.rejects(releaseImage('prepare', {image:'api', tag:'v3'}, fail, async () => {}), /503/);
  assert.equal(calls, 3);
});
