import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const dir = 'artifacts/runtime';
const files = [];
for (const name of (await readdir(dir)).sort()) {
  if (name === 'manifest.json') continue;
  const info = await stat(`${dir}/${name}`);
  files.push({name, bytes:info.size, sha256:createHash('sha256').update(await readFile(`${dir}/${name}`)).digest('hex')});
}
await writeFile(`${dir}/manifest.json`, JSON.stringify({schema:1, arch:'x86_64', diskBytes:4*1024**3, files},null,2));
