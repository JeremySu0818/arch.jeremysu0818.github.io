import { createKernel, F_FLUSH, FlushTracker, wispBackend } from 'unkernel/web';
import { validateExt4 } from './storage.js';

// Immutable OPFS images can be opened by several workers at once. Locality
// in EROFS metadata and compressed extents makes a bounded read cache useful.
class RootImage {
  constructor(file) {
    this.file = file;
    this.size = file.size;
    this.readOnly = true;
    this.reader = new FileReaderSync();
    this.chunks = new Map();
  }

  read(offset, views) {
    const chunkSize = 256 * 1024;
    for (const view of views) {
      if (offset + view.length > this.size)
        throw new Error('根映像讀取超出範圍。');
      let copied = 0;
      while (copied < view.length) {
        const index = Math.floor(offset / chunkSize);
        let chunk = this.chunks.get(index);
        if (chunk) this.chunks.delete(index);
        else {
          chunk = new Uint8Array(
            this.reader.readAsArrayBuffer(
              this.file.slice(index * chunkSize, (index + 1) * chunkSize),
            ),
          );
          if (!chunk.length) throw new Error('根映像讀取失敗。');
          if (this.chunks.size >= 64)
            this.chunks.delete(this.chunks.keys().next().value);
        }
        this.chunks.set(index, chunk);
        const start = offset % chunkSize;
        const count = Math.min(chunk.length - start, view.length - copied);
        view.set(chunk.subarray(start, start + count), copied);
        offset += count;
        copied += count;
      }
    }
  }
}

class DataDisk extends FlushTracker {
  constructor(handle) {
    super();
    this.handle = handle;
    this.size = handle.getSize();
    this.flags = F_FLUSH;
    this.persistent = true;
  }

  transfer(method, offset, views) {
    for (const view of views) {
      if (offset + view.length > this.size)
        throw new Error('資料磁碟存取超出範圍。');
      let done = 0;
      while (done < view.length) {
        const bytes = this.handle[method](view.subarray(done), {
          at: offset + done,
        });
        if (!bytes) throw new Error('OPFS 區塊存取失敗。');
        done += bytes;
      }
      offset += view.length;
    }
  }

  read(offset, views) {
    this.transfer('read', offset, views);
  }
  write(offset, views) {
    this.transfer('write', offset, views);
  }
  flush() {
    const sequence = this.begin();
    this.handle.flush();
    this.done(sequence);
  }
}

let vm;
async function run({ assets, disk, memoryMiB, proxy, cols, rows }) {
  const root = new RootImage(await assets['arch.erofs'].getFile());
  const kernel = await assets['unkernel.wasm'].getFile();
  await validateExt4(await disk.getFile());
  const handle = await disk.createSyncAccessHandle();
  try {
    vm = await createKernel({
      kernel: new Response(kernel, {
        headers: { 'Content-Type': 'application/wasm' },
      }),
      distro: root,
      disks: [new DataDisk(handle)],
      memoryMiB,
      memoryFallbackMiB: [],
      jit: true,
      net: proxy ? wispBackend(proxy) : undefined,
      consoleSize: { cols, rows },
      onOutput: (bytes) => postMessage({ type: 'output', bytes }),
      log: (message) => console.debug(message),
    });
    postMessage({ type: 'started' });
    const result = await vm.exited;
    handle.flush();
    return result;
  } finally {
    handle.close();
    vm = undefined;
  }
}

self.onmessage = async ({ data }) => {
  if (data.type === 'input') return vm?.write(data.text);
  if (data.type === 'resize') return vm?.resize(data.cols, data.rows);
  if (data.type !== 'boot') return;
  try {
    const result = await run(data);
    postMessage({ type: 'exit', code: result.code, reason: result.reason });
  } catch (error) {
    postMessage({ type: 'error', message: error.message || String(error) });
  }
};
