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

const OUTPUT_IMMEDIATE_BYTES = 65536;
const scratch = new Uint8Array(65536);

function transferChunk(
  handle: FileSystemSyncAccessHandle,
  method: 'read' | 'write',
  view: Uint8Array,
  done: number,
  at: number,
): number {
  if (!(view.buffer instanceof SharedArrayBuffer)) {
    const bytes = handle[method](view.subarray(done), { at });
    if (!bytes) throw new Error('OPFS 區塊存取失敗。');
    return bytes;
  }
  const chunk = scratch.subarray(
    0,
    Math.min(scratch.length, view.length - done),
  );
  if (method === 'write') {
    chunk.set(view.subarray(done, done + chunk.length));
  }
  const bytes = handle[method](chunk, { at });
  if (!bytes) throw new Error('OPFS 區塊存取失敗。');
  if (method === 'read') {
    view.set(chunk.subarray(0, bytes), done);
  }
  return bytes;
}

function syncTransfer(
  handle: FileSystemSyncAccessHandle,
  method: 'read' | 'write',
  offset: number,
  size: number,
  views: Uint8Array[],
  boundsError: string,
): void {
  let cursor = offset;
  for (const view of views) {
    if (cursor + view.length > size) {
      throw new Error(boundsError);
    }
    let done = 0;
    while (done < view.length) {
      done += transferChunk(handle, method, view, done, cursor + done);
    }
    cursor += view.length;
  }
}

class RootImage implements BlockDevice {
  readonly size: number;
  readonly readOnly = true;
  private readonly handle: FileSystemSyncAccessHandle | undefined;
  private readonly file: File | undefined;
  private readonly reader = new FileReaderSync();
  private readonly chunks = new Map<number, Uint8Array>();

  private constructor(
    file: File | undefined,
    handle: FileSystemSyncAccessHandle | undefined,
  ) {
    this.file = file;
    this.handle = handle;
    this.size = handle ? handle.getSize() : (file?.size ?? 0);
  }

  static async open(fileHandle: FileSystemFileHandle): Promise<RootImage> {
    try {
      const syncHandle = await fileHandle.createSyncAccessHandle({
        mode: 'read-only',
      });
      return new RootImage(undefined, syncHandle);
    } catch {
      return new RootImage(await fileHandle.getFile(), undefined);
    }
  }

  read(offset: number, views: Uint8Array[]): void {
    if (this.handle) {
      syncTransfer(
        this.handle,
        'read',
        offset,
        this.size,
        views,
        '根映像讀取超出範圍。',
      );
      return;
    }
    this.readBuffered(offset, views);
  }

  write(): void {
    throw new Error('根映像為唯讀。');
  }

  close(): void {
    this.handle?.close();
  }

  private readBuffered(offset: number, views: Uint8Array[]): void {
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

  private loadChunk(index: number, chunkSize: number): Uint8Array {
    const cached = this.chunks.get(index);
    if (cached) {
      this.chunks.delete(index);
      this.chunks.set(index, cached);
      return cached;
    }
    if (!this.file) throw new Error('根映像無法讀取。');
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
    syncTransfer(
      this.handle,
      'read',
      offset,
      this.size,
      views,
      '資料磁碟存取超出範圍。',
    );
  }

  write(offset: number, views: Uint8Array[]): void {
    syncTransfer(
      this.handle,
      'write',
      offset,
      this.size,
      views,
      '資料磁碟存取超出範圍。',
    );
  }

  flush(): void {
    const sequence = this.begin();
    this.handle.flush();
    this.done(sequence);
  }
}

let outputQueue: Uint8Array<ArrayBuffer>[] = [];
let outputBytes = 0;
let outputScheduled = false;

function flushOutput(): void {
  outputScheduled = false;
  if (!outputQueue.length) return;
  if (outputQueue.length === 1) {
    const [only] = outputQueue;
    outputQueue = [];
    outputBytes = 0;
    self.postMessage({ type: 'output', bytes: only } satisfies WorkerEvent, [
      only.buffer,
    ]);
    return;
  }
  const merged = new Uint8Array(outputBytes);
  let offset = 0;
  for (const chunk of outputQueue) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  outputQueue = [];
  outputBytes = 0;
  self.postMessage({ type: 'output', bytes: merged } satisfies WorkerEvent, [
    merged.buffer,
  ]);
}

function queueOutput(bytes: Uint8Array): void {
  if (!bytes.length) return;
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  outputQueue.push(copy);
  outputBytes += copy.length;
  if (outputBytes >= OUTPUT_IMMEDIATE_BYTES) {
    flushOutput();
    return;
  }
  if (!outputScheduled) {
    outputScheduled = true;
    queueMicrotask(flushOutput);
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
  cpus,
  proxy,
  cols,
  rows,
}: WorkerBootPayload<FileSystemFileHandle>): Promise<ExitResult> {
  const root = await RootImage.open(assets['arch.erofs']);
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
      memoryFallbackMiB: [2048, 1536, 1024, 512],
      cpus,
      jit: true,
      net: proxy ? wispBackend(proxy) : undefined,
      consoleSize: { cols, rows },
      onOutput: queueOutput,
      log: (message) => {
        console.debug(message);
      },
    });
    postEvent({ type: 'started' });
    const result = await vm.exited;
    handle.flush();
    return result;
  } finally {
    flushOutput();
    handle.close();
    root.close();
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
    flushOutput();
    postEvent({ type: 'exit', code: result.code, reason: result.reason });
  } catch (error) {
    flushOutput();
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
