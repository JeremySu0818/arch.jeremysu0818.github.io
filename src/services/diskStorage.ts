import { createSHA256 } from 'hash-wasm';
import { readKwsparse } from 'unkernel/web';
import { DISK_LOCK_PREFIX, DISKS_DIR } from '../shared/constants';
import { isQuotaExceededError } from '../shared/errors';
import { validateExt4 } from '../shared/ext4';
import { t } from '../shared/i18n';

export interface DiskMetadata {
  readonly id: string;
  readonly file: string;
  readonly name: string;
  readonly created: string;
}

export interface DiskEntry extends DiskMetadata {
  readonly bytes: number;
}

export interface ImportProgress {
  readonly received: number;
  readonly written: number;
}

export interface ImportDiskOptions {
  readonly name: string;
  readonly expectedHash?: string;
  readonly expectedBytes?: number;
  readonly gzip?: boolean;
  readonly progress?: (state: ImportProgress) => void;
  readonly onVerifying?: () => void;
}

function isDiskMetadata(value: unknown): value is DiskMetadata {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === 'string' &&
    typeof record.file === 'string' &&
    typeof record.name === 'string' &&
    typeof record.created === 'string'
  );
}

export async function diskDirectory(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DISKS_DIR, { create: true });
}

export async function disks(): Promise<DiskEntry[]> {
  const dir = await diskDirectory();
  const result: DiskEntry[] = [];
  for await (const [name, entry] of dir.entries()) {
    if (!name.endsWith('.json') || entry.kind !== 'file') continue;
    const raw: unknown = JSON.parse(
      await (await (entry as FileSystemFileHandle).getFile()).text(),
    );
    if (!isDiskMetadata(raw)) continue;
    const file = await (await dir.getFileHandle(raw.file)).getFile();
    result.push({ ...raw, bytes: file.size });
  }
  return result.sort((a, b) => b.created.localeCompare(a.created));
}

export async function exclusive<T>(
  id: string,
  task: () => Promise<T>,
): Promise<T> {
  return navigator.locks.request(
    `${DISK_LOCK_PREFIX}${id}`,
    { ifAvailable: true },
    (lock) => {
      if (!lock) {
        throw new Error(t('disk.inUse'));
      }
      return task();
    },
  );
}

async function recordDisk(
  dir: FileSystemDirectoryHandle,
  id: string,
  filename: string,
  name: string,
): Promise<DiskMetadata> {
  const metadata: DiskMetadata = {
    id,
    file: filename,
    name,
    created: new Date().toISOString(),
  };
  const handle = await dir.getFileHandle(`${id}.json`, { create: true });
  const writer = await handle.createWritable();
  try {
    await writer.write(JSON.stringify(metadata));
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => undefined);
    throw error;
  }
  return metadata;
}

export async function createDisk(
  template: Blob,
  name: string,
  expectedSize: number,
  onVerifying?: () => void,
): Promise<DiskMetadata> {
  const image = await readKwsparse(await template.arrayBuffer());
  if (image.size !== expectedSize) {
    throw new Error(t('disk.templateSizeMismatch'));
  }
  const dir = await diskDirectory();
  const id = crypto.randomUUID();
  const filename = `${id}.raw`;
  const handle = await dir.getFileHandle(filename, { create: true });
  let writer: FileSystemWritableFileStream | null = null;
  try {
    writer = await handle.createWritable();
    await writer.truncate(image.size);
    for (let i = 0; i < image.indices.length; ) {
      const start = i;
      i += 1;
      while (
        i < image.indices.length &&
        image.indices[i] === image.indices[i - 1] + 1
      ) {
        i += 1;
      }
      await writer.write({
        type: 'write',
        position: image.indices[start] * image.blockSize,
        data: image.data.slice(start * image.blockSize, i * image.blockSize),
      });
    }
    onVerifying?.();
    await writer.close();
    writer = null;
    await validateExt4(await handle.getFile());
    return await recordDisk(dir, id, filename, name);
  } catch (error) {
    if (writer) await writer.abort().catch(() => undefined);
    await dir.removeEntry(`${id}.json`).catch(() => undefined);
    await dir.removeEntry(filename).catch(() => undefined);
    if (isQuotaExceededError(error)) {
      throw new Error(t('error.insufficientQuotaCreate'), { cause: error });
    }
    throw error;
  }
}

async function writeBatchedStream(
  data: ReadableStream<Uint8Array<ArrayBuffer>>,
  writer: FileSystemWritableFileStream,
  expectedBytes: number | undefined,
  onProgress: (written: number) => void,
): Promise<number> {
  const reader = data.getReader();
  const batch = new Uint8Array(1024 * 1024);
  let buffered = 0;
  let written = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      written += value.byteLength;
      if (expectedBytes && written > expectedBytes) {
        throw new Error(t('disk.imageExceedsDeclaredSize'));
      }
      for (let offset = 0; offset < value.byteLength; ) {
        const count = Math.min(
          batch.byteLength - buffered,
          value.byteLength - offset,
        );
        batch.set(value.subarray(offset, offset + count), buffered);
        buffered += count;
        offset += count;
        if (buffered === batch.byteLength) {
          await writer.write(batch);
          buffered = 0;
        }
      }
      onProgress(written);
    }
    if (buffered) await writer.write(batch.subarray(0, buffered));
  } finally {
    await reader.cancel();
  }
  return written;
}

export async function importDisk(
  source: ReadableStream<Uint8Array<ArrayBuffer>>,
  {
    name,
    expectedHash,
    expectedBytes,
    gzip = false,
    progress = () => undefined,
    onVerifying,
  }: ImportDiskOptions,
): Promise<DiskMetadata> {
  const dir = await diskDirectory();
  const id = crypto.randomUUID();
  const filename = `${id}.raw`;
  const handle = await dir.getFileHandle(filename, { create: true });
  let writer: FileSystemWritableFileStream | null = null;
  try {
    writer = await handle.createWritable();
    const hash = await createSHA256();
    hash.init();
    let received = 0;
    const hashed = source.pipeThrough(
      new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
        transform(chunk, controller) {
          hash.update(chunk);
          received += chunk.length;
          progress({ received, written: 0 });
          controller.enqueue(chunk);
        },
      }),
    );
    const data = gzip
      ? hashed.pipeThrough(new DecompressionStream('gzip'))
      : hashed;
    const written = await writeBatchedStream(
      data,
      writer,
      expectedBytes,
      (totalWritten) => {
        progress({ received, written: totalWritten });
      },
    );
    if (expectedHash && hash.digest('hex') !== expectedHash) {
      throw new Error(t('disk.sha256Failed'));
    }
    if (expectedBytes && written !== expectedBytes) {
      throw new Error(t('disk.downloadIncomplete'));
    }
    onVerifying?.();
    await writer.close();
    writer = null;
    await validateExt4(await handle.getFile());
    return await recordDisk(dir, id, filename, name);
  } catch (error) {
    if (writer) await writer.abort().catch(() => undefined);
    await dir.removeEntry(`${id}.json`).catch(() => undefined);
    await dir.removeEntry(filename).catch(() => undefined);
    if (isQuotaExceededError(error)) {
      throw new Error(t('error.insufficientQuota'), { cause: error });
    }
    throw error;
  }
}

export async function removeDisk(disk: DiskEntry): Promise<void> {
  await exclusive(disk.id, async () => {
    const dir = await diskDirectory();
    await dir.removeEntry(disk.file);
    await dir.removeEntry(`${disk.id}.json`);
  });
}

export async function resizeDisk(
  disk: DiskEntry,
  size: number,
): Promise<void> {
  if (!Number.isSafeInteger(size) || size <= disk.bytes) {
    throw new Error(t('disk.newSizeMustBeLarger'));
  }
  await exclusive(disk.id, async () => {
    const handle = await (await diskDirectory()).getFileHandle(disk.file);
    const writer = await handle.createWritable({ keepExistingData: true });
    try {
      await writer.truncate(size);
      await writer.close();
    } catch (error) {
      await writer.abort().catch(() => undefined);
      if (isQuotaExceededError(error)) {
        throw new Error(t('error.insufficientQuota'), { cause: error });
      }
      throw error;
    }
  });
}

export async function exportDisk(disk: DiskEntry): Promise<void> {
  await exclusive(disk.id, async () => {
    const file = await (
      await (await diskDirectory()).getFileHandle(disk.file)
    ).getFile();
    if (window.showSaveFilePicker) {
      const target = await window.showSaveFilePicker({
        suggestedName: `${disk.name}.raw`,
      });
      await file.stream().pipeTo(await target.createWritable());
      return;
    }
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${disk.name}.raw`;
    anchor.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 60000);
  });
}
