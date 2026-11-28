import {
  type BlockDevice,
  createKernel,
  type ExitResult,
  F_FLUSH,
  FlushTracker,
  type KernelInstance,
  wispBackend,
} from 'unkernel/web';
import { validateExt4 } from '../shared/ext4';
import {
  type WorkerBootPayload,
  type WorkerCommand,
  type WorkerEvent,
} from '../shared/protocol';

declare const self: DedicatedWorkerGlobalScope;

class RootImage implements BlockDevice {
  readonly size: number;
  readonly readOnly = true;
  private readonly file: File;
  private readonly reader = new FileReaderSync();
  private readonly chunks = new Map<number, Uint8Array>();

  constructor(file: File) {
    this.file = file;
    this.size = file.size;
  }

  read(offset: number, views: Uint8Array[]): void {
    const chunkSize = 256 * 1024;
    let cursor = offset;
    for (const view of views) {
      if (cursor + view.length > this.size) {
        throw new Error('根映像讀取超出範圍。');
      }
      let copied = 0;
      while (copied < view.length) {
        const index = Math.floor(cursor / chunkSize);
        const chunk = this.loadChunk(index, chunkSize);
        const start = cursor % chunkSize;
        const count = Math.min(chunk.length - start, view.length - copied);
        view.set(chunk.subarray(start, start + count), copied);
        cursor += count;
        copied += count;
      }
    }
  }

  write(): void {
    throw new Error('根映像為唯讀。');
  }

  private loadChunk(index: number, chunkSize: number): Uint8Array {
    const cached = this.chunks.get(index);
    if (cached) {
      this.chunks.delete(index);
      this.chunks.set(index, cached);
      return cached;
    }
    const chunk = new Uint8Array(
      this.reader.readAsArrayBuffer(
        this.file.slice(index * chunkSize, (index + 1) * chunkSize),
      ),
    );
    if (!chunk.length) throw new Error('根映像讀取失敗。');
    if (this.chunks.size >= 64) {
      const oldest = this.chunks.keys().next().value;
      if (oldest !== undefined) this.chunks.delete(oldest);
    }
    this.chunks.set(index, chunk);
    return chunk;
  }
}

class DataDisk extends FlushTracker implements BlockDevice {
  readonly size: number;
  readonly flags = F_FLUSH;
  readonly persistent = true;
  private readonly handle: FileSystemSyncAccessHandle;

  constructor(handle: FileSystemSyncAccessHandle) {
    super();
    this.handle = handle;
    this.size = handle.getSize();
  }

  read(offset: number, views: Uint8Array[]): void {
    this.transfer('read', offset, views);
  }

  write(offset: number, views: Uint8Array[]): void {
    this.transfer('write', offset, views);
  }

  flush(): void {
    const sequence = this.begin();
    this.handle.flush();
    this.done(sequence);
  }

  private transfer(
    method: 'read' | 'write',
    offset: number,
    views: Uint8Array[],
  ): void {
    let cursor = offset;
    for (const view of views) {
      if (cursor + view.length > this.size) {
        throw new Error('資料磁碟存取超出範圍。');
      }
      let done = 0;
      while (done < view.length) {
        const bytes = this.handle[method](view.subarray(done), {
          at: cursor + done,
        });
        if (!bytes) throw new Error('OPFS 區塊存取失敗。');
        done += bytes;
      }
      cursor += view.length;
    }
  }
}

function postEvent(event: WorkerEvent): void {
  self.postMessage(event);
}

let vm: KernelInstance | undefined;

async function run({
  assets,
  disk,
  memoryMiB,
  proxy,
  cols,
  rows,
}: WorkerBootPayload<FileSystemFileHandle>): Promise<ExitResult> {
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
      onOutput: (bytes) => {
        postEvent({ type: 'output', bytes });
      },
      log: (message) => {
        console.debug(message);
      },
    });
    postEvent({ type: 'started' });
    const result = await vm.exited;
    handle.flush();
    return result;
  } finally {
    handle.close();
    vm = undefined;
  }
}

async function handleCommand(
  command: WorkerCommand<FileSystemFileHandle>,
): Promise<void> {
  if (command.type === 'input') {
    vm?.write(command.text);
    return;
  }
  if (command.type === 'resize') {
    vm?.resize(command.cols, command.rows);
    return;
  }
  try {
    const result = await run(command);
    postEvent({ type: 'exit', code: result.code, reason: result.reason });
  } catch (error) {
    postEvent({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

self.onmessage = (
  event: MessageEvent<WorkerCommand<FileSystemFileHandle>>,
): void => {
  void handleCommand(event.data);
};
