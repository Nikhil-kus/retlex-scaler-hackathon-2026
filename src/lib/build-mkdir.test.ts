import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolve } from 'node:path';
import { retryMkdir, outputDirectory } from '../../scripts/build-next.mjs';

test('build mkdir retries transient EPERM and returns the actual operation result', async () => {
  let calls = 0;
  const waits: number[] = [];
  const result = await retryMkdir(async () => {
    calls++;
    if (calls < 3) throw Object.assign(new Error('temporary'), { code: 'EPERM' });
    return 'created';
  }, async (ms: number) => { waits.push(ms); });
  assert.equal(result, 'created');
  assert.equal(calls, 3);
  assert.deepEqual(waits, [150, 300]);
});
test('persistent permission errors and genuine filesystem failures still fail the build', async () => {
  for (const code of ['EPERM', 'ENOSPC', 'EACCES']) {
    let calls = 0;
    const error = Object.assign(new Error('fixture'), { code });
    await assert.rejects(retryMkdir(async () => { calls++; throw error; }, async () => {}), error);
    assert.equal(calls, code === 'EPERM' ? 5 : 1);
  }
});
test('build mkdir workaround is confined to the generated output directory', () => {
  const root = resolve('.next-retlex');
  assert(outputDirectory(resolve('.next-retlex/server/app'), root));
  assert(!outputDirectory(resolve('.next-retlex-neighbor/server'), root));
  assert(!outputDirectory(resolve('src/app'), root));
});
