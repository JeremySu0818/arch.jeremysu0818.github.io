import { open, readFile, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { isZeroBlock, kwsparseHeader, readKwsparse } from 'unkernel/node';

const dir = 'artifacts/native';
const ext4Path = process.argv[2];
if (!ext4Path)
  throw new Error('Usage: node scripts/manifest.mjs <kwdata.ext4>');

const BLOCK = 4096;
const fh = await open(ext4Path, 'r');
let diskBytes;
const indices = [];
const data = [];
try {
  diskBytes = (await fh.stat()).size;
  if (diskBytes !== 1073741824)
    throw new Error(`Expected 1 GiB ext4 image, got ${diskBytes}`);
  const chunk = Buffer.allocUnsafe(1 << 20);
  for (let off = 0; off < diskBytes; off += chunk.length) {
    const { bytesRead } = await fh.read(
      chunk,
      0,
      Math.min(chunk.length, diskBytes - off),
      off,
    );
    for (let o = 0; o < bytesRead; o += BLOCK) {
      const blk = chunk.subarray(o, o + BLOCK);
      if (isZeroBlock(blk)) continue;
      indices.push((off + o) / BLOCK);
      data.push(Buffer.from(blk));
    }
  }
} finally {
  await fh.close();
}

const raw = Buffer.concat([kwsparseHeader(diskBytes, BLOCK, indices), ...data]);
const template = gzipSync(raw, { level: 9 });
const decoded = await readKwsparse(template);
if (decoded.size !== 1073741824)
  throw new Error(`Unexpected kwsparse decoded size: ${decoded.size}`);
await writeFile(dir + '/data.kwsparse.gz', template);

const files = [];
for (const name of ['unkernel.wasm', 'arch.erofs', 'data.kwsparse.gz']) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(dir + '/' + name)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  files.push({ name, bytes, sha256: hash.digest('hex') });
}
await writeFile(
  dir + '/manifest.json',
  JSON.stringify({ schema: 2, arch: 'x86_64', diskBytes, files }, null, 2),
);
