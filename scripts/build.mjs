import { build } from 'esbuild';
import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });
await build({
  entryPoints: ['src/app.js', 'src/kernel-worker.js'],
  outdir: 'dist',
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022'],
  legalComments: 'eof',
  banner: {
    js: '// @license magnet:?xt=urn:btih:cf05388f2679ee054f2beb29a391d25f4e673ac3&dn=gpl-2.0.txt GPL-2.0-or-later',
  },
  footer: { js: '// @license-end' },
});
try {
  await cp('artifacts/native', 'dist/runtime', { recursive: true });
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
const files = [
  './',
  './index.html',
  './app.js',
  './app.css',
  './kernel-worker.js',
  './manifest.webmanifest',
  './icons/arch.svg',
  './icons/arch-192.png',
  './icons/arch-512.png',
];
const hash = createHash('sha256');
for (const file of files.filter((f) => f !== './'))
  hash.update(await readFile(`dist/${file.slice(2)}`));
const worker = (await readFile('public/sw.js', 'utf8'))
  .replace('__SHELL_VERSION__', hash.digest('hex').slice(0, 16))
  .replace('__SHELL_FILES__', JSON.stringify(files));
await writeFile('dist/sw.js', worker);
await writeFile('dist/.nojekyll', '');
console.log('Built dist/');
