import { readKwsparse } from 'unkernel/web';
import { createSHA256 } from 'hash-wasm';
export const diskDirectory = async () =>
  (await navigator.storage.getDirectory()).getDirectoryHandle(
    'arch-native-disks',
    { create: true },
  );
export async function disks() {
  const dir = await diskDirectory(),
    result = [];
  for await (const [name, entry] of dir.entries()) {
    if (!name.endsWith('.json') || entry.kind !== 'file') continue;
    const meta = JSON.parse(await (await entry.getFile()).text());
    const file = await (await dir.getFileHandle(meta.file)).getFile();
    result.push({ ...meta, bytes: file.size });
  }
  return result.sort((a, b) => b.created.localeCompare(a.created));
}
export async function exclusive(id, task) {
  return navigator.locks.request(
    `arch-disk:${id}`,
    { ifAvailable: true },
    (lock) => {
      if (!lock)
        throw new Error('這顆磁碟正由另一個分頁使用。請先關閉該環境。');
      return task();
    },
  );
}
export async function validateExt4(file) {
  if (file.size < 2048) throw new Error('磁碟過小。');
  const view = new DataView(await file.slice(1024, 2048).arrayBuffer());
  if (file.size % 512 !== 0) throw new Error('ext4 映像大小必須對齊磁區。');
  if (view.getUint16(56, true) !== 0xef53)
    throw new Error('請匯入未分割的 ext4 raw 檔案系統映像。');
  const label = new TextDecoder()
    .decode(new Uint8Array(view.buffer, 120, 16))
    .replace(/\0.*$/, '');
  if (label !== 'kwdata')
    throw new Error('需要卷標為 kwdata 的 ext4 資料磁碟。');
}

async function recordDisk(dir, id, filename, name) {
  const metadata = {
    id,
    file: filename,
    name,
    created: new Date().toISOString(),
  };
  const handle = await dir.getFileHandle(id + '.json', { create: true });
  const writer = await handle.createWritable();
  try {
    await writer.write(JSON.stringify(metadata));
    await writer.close();
  } catch (error) {
    await writer.abort().catch(() => {});
    throw error;
  }
  return metadata;
}

export async function createDisk(template, name, expectedSize) {
  const image = await readKwsparse(await template.arrayBuffer());
  if (image.size !== expectedSize) throw new Error('磁碟範本容量與清單不符。');
  const dir = await diskDirectory(),
    id = crypto.randomUUID(),
    filename = id + '.raw';
  const handle = await dir.getFileHandle(filename, { create: true });
  let writer;
  try {
    writer = await handle.createWritable();
    await writer.truncate(image.size);
    for (let i = 0; i < image.indices.length;) {
      const start = i++;
      while (
        i < image.indices.length &&
        image.indices[i] === image.indices[i - 1] + 1
      )
        i++;
      await writer.write({
        type: 'write',
        position: image.indices[start] * image.blockSize,
        data: image.data.subarray(start * image.blockSize, i * image.blockSize),
      });
    }
    await writer.close();
    writer = null;
    await validateExt4(await handle.getFile());
    return await recordDisk(dir, id, filename, name);
  } catch (error) {
    if (writer) await writer.abort().catch(() => {});
    await dir.removeEntry(id + '.json').catch(() => {});
    await dir.removeEntry(filename).catch(() => {});
    throw error;
  }
}

export async function importDisk(
  source,
  { name, expectedHash, expectedBytes, gzip = false, progress = () => {} },
) {
  const dir = await diskDirectory(),
    id = crypto.randomUUID(),
    filename = `${id}.raw`;
  const handle = await dir.getFileHandle(filename, { create: true });
  let writer;
  try {
    writer = await handle.createWritable();
    const hash = await createSHA256();
    hash.init();
    let received = 0,
      written = 0;
    const hashed = source.pipeThrough(
      new TransformStream({
        transform(chunk, controller) {
          hash.update(chunk);
          received += chunk.length;
          progress({ received, written });
          controller.enqueue(chunk);
        },
      }),
    );
    const data = gzip
      ? hashed.pipeThrough(new DecompressionStream('gzip'))
      : hashed;
    const reader = data.getReader();
    const batch = new Uint8Array(1024 * 1024);
    let buffered = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        written += value.byteLength;
        if (expectedBytes && written > expectedBytes)
          throw new Error('映像超過宣告大小。');
        // Decompression emits small chunks; batch IPC writes without buffering the image.
        for (let offset = 0; offset < value.byteLength;) {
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
        progress({ received, written });
      }
      if (buffered) await writer.write(batch.subarray(0, buffered));
    } finally {
      await reader.cancel();
    }
    if (expectedHash && hash.digest('hex') !== expectedHash)
      throw new Error('映像 SHA-256 校驗失敗，已捨棄下載。');
    if (expectedBytes && written !== expectedBytes)
      throw new Error('映像下載不完整。');
    await writer.close();
    writer = null;
    await validateExt4(await handle.getFile());
    return await recordDisk(dir, id, filename, name);
  } catch (error) {
    if (writer) await writer.abort().catch(() => {});
    await dir.removeEntry(`${id}.json`).catch(() => {});
    await dir.removeEntry(filename).catch(() => {});
    throw error;
  }
}
export async function removeDisk(disk) {
  return exclusive(disk.id, async () => {
    const dir = await diskDirectory();
    await dir.removeEntry(disk.file);
    await dir.removeEntry(`${disk.id}.json`);
  });
}
export async function resizeDisk(disk, size) {
  if (!Number.isSafeInteger(size) || size <= disk.bytes)
    throw new Error('新容量必須大於目前容量。');
  return exclusive(disk.id, async () => {
    const handle = await (await diskDirectory()).getFileHandle(disk.file);
    const writer = await handle.createWritable({ keepExistingData: true });
    try {
      await writer.truncate(size);
      await writer.close();
    } catch (e) {
      await writer.abort();
      throw e;
    }
  });
}
export async function exportDisk(disk) {
  return exclusive(disk.id, async () => {
    const file = await (
      await (await diskDirectory()).getFileHandle(disk.file)
    ).getFile();
    if ('showSaveFilePicker' in window) {
      const target = await window.showSaveFilePicker({
        suggestedName: `${disk.name}.raw`,
      });
      await file.stream().pipeTo(await target.createWritable());
    } else {
      const url = URL.createObjectURL(file),
        a = document.createElement('a');
      a.href = url;
      a.download = `${disk.name}.raw`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  });
}
