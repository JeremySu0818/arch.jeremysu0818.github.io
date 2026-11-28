import { createSHA256 } from 'hash-wasm';
export async function loadManifest() {
  const res = await fetch('./runtime/manifest.json');
  if (!res.ok) throw new Error(`執行環境清單無法載入（HTTP ${res.status}）。`);
  const manifest = await res.json();
  const required = ['qemu.mjs','qemu-system-x86_64.wasm','qemu-system-x86_64.worker.js','bzImage','initramfs.img','bios-256k.bin','vgabios-stdvga.bin','kvmvapic.bin','linuxboot_dma.bin','efi-virtio.rom','arch.raw.gz'];
  if (manifest.schema !== 1 || manifest.arch !== 'x86_64' || !Number.isSafeInteger(manifest.diskBytes) || manifest.diskBytes<2048) throw new Error('不支援的執行環境清單。');
  for (const name of required) {
    const entry = manifest.files.find(f=>f.name === name);
    if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) throw new Error(`清單缺少有效的 ${name}。`);
  }
  return manifest;
}
export async function cacheRuntime(manifest, progress) {
  const cache = await caches.open('arch-runtime-v1');
  for (const entry of manifest.files.filter(f=>f.name !== 'arch.raw.gz')) {
    if (!/^[\w.-]+$/.test(entry.name)) throw new Error('非法資產路徑。');
    const url = new URL(`./runtime/${entry.name}`, location.href).href;
    const old = await cache.match(url);
    if (old?.headers.get('X-Arch-SHA256') === entry.sha256) continue;
    const res = await fetch(url, {cache:'no-cache'});
    if (!res.ok) throw new Error(`下載 ${entry.name} 失敗：${res.status}`);
    const hash = await createSHA256(); hash.init(); let bytes = 0;
    const stream = res.body.pipeThrough(new TransformStream({transform(chunk,c) {
      hash.update(chunk); bytes+=chunk.byteLength; progress(`${entry.name} · ${Math.round(bytes/1024**2)} MiB`); c.enqueue(chunk);
    }}));
    const headers = new Headers(res.headers); headers.set('X-Arch-SHA256',entry.sha256);
    // Cache API streams to disk rather than retaining the entire Wasm binary in JS memory.
    await cache.put(url,new Response(stream,{headers}));
    if (hash.digest('hex') !== entry.sha256 || bytes !== entry.bytes) {
      await cache.delete(url); throw new Error(`${entry.name} 完整性校驗失敗。`);
    }
  }
  await cache.put(new URL('./runtime/manifest.json',location.href),new Response(JSON.stringify(manifest),{headers:{'Content-Type':'application/json'}}));
}
