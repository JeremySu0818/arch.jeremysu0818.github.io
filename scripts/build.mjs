import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const LICENSE_BANNER = {
  js: '// @license magnet:?xt=urn:btih:cf05388f2679ee054f2beb29a391d25f4e673ac3&dn=gpl-2.0.txt GPL-2.0-or-later',
};
const LICENSE_FOOTER = { js: '// @license-end' };

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await cp('public', 'dist', { recursive: true });

const buildOptions = {
  outdir: 'dist',
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022'],
  legalComments: 'eof',
  banner: LICENSE_BANNER,
  footer: LICENSE_FOOTER,
};

async function versionFile(name) {
  const content = await readFile(`dist/${name}`);
  const digest = createHash('sha256').update(content).digest('hex').slice(0, 16);
  const dot = name.lastIndexOf('.');
  const versioned = `${name.slice(0, dot)}-${digest}${name.slice(dot)}`;
  await rename(`dist/${name}`, `dist/${versioned}`);
  return versioned;
}

await build({ ...buildOptions, entryPoints: { 'kernel-worker': 'src/worker/kernel-worker.ts' } });
const workerFile = await versionFile('kernel-worker.js');
await build({
  ...buildOptions,
  entryPoints: { app: 'src/app.ts' },
  define: { WORKER_FILE: JSON.stringify(`./${workerFile}`) },
});
const appFile = await versionFile('app.js');
const cssFile = await versionFile('app.css');
const html = (await readFile('dist/index.html', 'utf8'))
  .replace('./app.js', `./${appFile}`)
  .replace('./app.css', `./${cssFile}`);
await writeFile('dist/index.html', html);

try {
  await cp('artifacts/native', 'dist/runtime', { recursive: true });
} catch (error) {
  if (
    !(error instanceof Error && 'code' in error && error.code === 'ENOENT')
  ) {
    throw error;
  }
}

const files = [
  './',
  './index.html',
  `./${appFile}`,
  `./${cssFile}`,
  `./${workerFile}`,
  './manifest.webmanifest',
  './icons/arch.svg',
  './icons/arch-192.png',
  './icons/arch-512.png',
];

const hash = createHash('sha256');
for (const file of files.filter((entry) => entry !== './')) {
  hash.update(await readFile(`dist/${file.slice(2)}`));
}

await build({
  entryPoints: { sw: 'src/worker/sw.ts' },
  outdir: 'dist',
  bundle: true,
  minify: true,
  format: 'iife',
  target: ['es2022'],
  legalComments: 'eof',
  banner: LICENSE_BANNER,
  footer: LICENSE_FOOTER,
  define: {
    __SHELL_VERSION__: JSON.stringify(hash.digest('hex').slice(0, 16)),
    __SHELL_FILES__: JSON.stringify(files),
  },
});

await writeFile('dist/.nojekyll', '');
console.log('Built dist/');
