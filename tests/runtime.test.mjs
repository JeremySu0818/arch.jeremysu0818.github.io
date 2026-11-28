import test from 'node:test';
import assert from 'node:assert/strict';
import { loadManifest } from '../src/runtime.js';
const required = ['unkernel.wasm', 'arch.erofs', 'data.kwsparse.gz'];
const valid = () => ({
  schema: 2,
  arch: 'x86_64',
  diskBytes: 4 * 1024 ** 3,
  files: required.map((name) => ({ name, bytes: 1, sha256: 'a'.repeat(64) })),
});
test('manifest rejects wrong architecture, truncated metadata and absent artifacts', async () => {
  const original = globalThis.fetch;
  try {
    for (const mutate of [
      (m) => (m.arch = 'i386'),
      (m) => m.files.pop(),
      (m) => (m.files[0].sha256 = 'bad'),
      (m) => (m.diskBytes = -1),
    ]) {
      const m = valid();
      mutate(m);
      globalThis.fetch = async () => new Response(JSON.stringify(m));
      await assert.rejects(loadManifest());
    }
    globalThis.fetch = async () => new Response(JSON.stringify(valid()));
    assert.equal((await loadManifest()).arch, 'x86_64');
  } finally {
    globalThis.fetch = original;
  }
});
