import { createSHA256 } from 'hash-wasm';

const required = ['unkernel.wasm', 'arch.erofs', 'data.kwsparse.gz'];
const cacheName = 'arch-runtime-v2';

export async function loadManifest() {
  const response = await fetch('./runtime/manifest.json');
  if (!response.ok)
    throw new Error(`執行環境清單無法載入（HTTP ${response.status}）。`);
  const manifest = await response.json();
  if (
    manifest.schema !== 2 ||
    manifest.arch !== 'x86_64' ||
    !Number.isSafeInteger(manifest.diskBytes) ||
    manifest.diskBytes < 2048 ||
    !Array.isArray(manifest.files) ||
    manifest.files.length !== required.length
  ) {
    throw new Error('不支援的執行環境清單。');
  }
  for (const name of required) {
    const entry = manifest.files.find((f) => f.name === name);
    if (
      !entry ||
      !/^[a-f0-9]{64}$/.test(entry.sha256) ||
      !Number.isSafeInteger(entry.bytes) ||
      entry.bytes <= 0
    ) {
      throw new Error(`清單缺少有效的 ${name}。`);
    }
  }
  return manifest;
}

async function verifiedStream(entry, progress) {
  const response = await fetch(`./runtime/${entry.name}`, {
    cache: 'no-cache',
  });
  if (!response.ok)
    throw new Error(`下載 ${entry.name} 失敗（HTTP ${response.status}）。`);
  const hash = await createSHA256();
  hash.init();
  let bytes = 0,
    reported = -1;
  return response.body.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > entry.bytes)
          throw new Error(`${entry.name} 超過清單大小。`);
        hash.update(chunk);
        const percent = Math.floor((100 * bytes) / entry.bytes);
        if (percent !== reported) progress(`${entry.name} · ${percent}%`);
        reported = percent;
        controller.enqueue(chunk);
      },
      flush() {
        if (bytes !== entry.bytes || hash.digest('hex') !== entry.sha256) {
          throw new Error(`${entry.name} 完整性校驗失敗。`);
        }
      },
    }),
  );
}

// An OPFS writable commits on close. Readers see the verified image only after
// the final hash check. A digest in each filename also isolates running releases.
export async function cacheRuntime(manifest, progress) {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('arch-runtime-assets', {
    create: true,
  });
  const handles = {};
  for (const entry of manifest.files) {
    const key = `${entry.sha256}-${entry.name}`;
    handles[entry.name] = await navigator.locks.request(key, async () => {
      const handle = await dir.getFileHandle(key, { create: true });
      if ((await handle.getFile()).size !== entry.bytes) {
        const stream = await verifiedStream(entry, progress);
        await stream.pipeTo(await handle.createWritable());
      }
      return handle;
    });
  }
  const cache = await caches.open(cacheName);
  await cache.put(
    new URL('./runtime/manifest.json', location.href),
    new Response(JSON.stringify(manifest), {
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  return handles;
}
