import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { watch } from 'node:fs';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startServer } from './serve.mjs';

const RUNTIME_FILES = [
  'artifacts/native/unkernel.wasm',
  'artifacts/native/arch.erofs',
  'artifacts/native/data.kwsparse.gz',
  'artifacts/native/manifest.json',
];
const CACHE_KEY_FILE = '.build/native/.dev-cache-key';

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} ${args.join(' ')} exited ${code}`)),
    );
  });
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function collectFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const files = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(full)));
    else if (entry.isFile()) files.push(full);
  }
  return files;
}

async function runtimeInputs() {
  return [
    ...(await collectFiles('guest')),
    'scripts/build-engine.sh',
    'scripts/manifest.mjs',
  ];
}

async function computeRuntimeKey() {
  const hash = createHash('sha256');
  for (const file of await runtimeInputs()) {
    hash.update(file);
    hash.update('\0');
    hash.update(await readFile(file));
  }
  return hash.digest('hex');
}

async function artifactsUpToDate(key) {
  for (const file of RUNTIME_FILES) {
    if (!(await exists(file))) return false;
  }
  if (await exists(CACHE_KEY_FILE)) {
    return (await readFile(CACHE_KEY_FILE, 'utf8')).trim() === key;
  }
  await mkdir('.build/native', { recursive: true });
  await writeFile(CACHE_KEY_FILE, key);
  return true;
}

async function ensureRuntimeArtifacts(force = false) {
  const key = await computeRuntimeKey();
  if (!force && (await artifactsUpToDate(key))) {
    console.log('[dev] Runtime artifacts up to date (cache hit)');
    return;
  }
  console.log('[dev] Building Arch userland for the Wasm Linux kernel...');
  await run('bash', ['scripts/build-engine.sh']);
  await mkdir('.build/native', { recursive: true });
  await writeFile(CACHE_KEY_FILE, key);
}

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

if (process.env.PAGES_MODE === '1') {
  if (!(await exists('dist/index.html'))) {
    await run(npmCmd, ['run', 'build']);
  }
  startServer({ liveReload: false });
} else {
  await run(npmCmd, ['run', 'check']);
  await run(npmCmd, ['test']);
  await ensureRuntimeArtifacts();
  await run(npmCmd, ['run', 'release']);

  const { broadcastReload, close } = startServer({ liveReload: true });

  let pending = new Set();
  let timer = null;
  let runningQueue = Promise.resolve();

  const flush = () => {
    const scopes = new Set(pending);
    pending.clear();
    timer = null;

    runningQueue = runningQueue
      .then(async () => {
        if (scopes.has('engine')) {
          console.log('[dev] Engine inputs changed, rebuilding runtime...');
          await ensureRuntimeArtifacts(true);
          await run(npmCmd, ['run', 'release']);
          broadcastReload();
          console.log('[dev] Reloaded');
        } else if (scopes.has('app')) {
          console.log('[dev] Source changed, checking and rebuilding...');
          await run(npmCmd, ['run', 'check']);
          await run(npmCmd, ['run', 'build']);
          await run(process.execPath, ['scripts/verify-release.mjs']);
          broadcastReload();
          console.log('[dev] Reloaded');
        } else if (scopes.has('test')) {
          console.log('[dev] Tests changed, running check & test...');
          await run(npmCmd, ['run', 'check']);
          await run(npmCmd, ['test']);
        }
      })
      .catch((err) => {
        console.error('[dev] Build/check failed:', err.message);
      });
  };

  const schedule = (scope) => {
    pending.add(scope);
    if (timer) clearTimeout(timer);
    timer = setTimeout(flush, 120);
  };

  const watchers = [
    watch('src', { recursive: true }, () => schedule('app')),
    watch('public', { recursive: true }, () => schedule('app')),
    watch('tests', { recursive: true }, () => schedule('test')),
    watch('guest', { recursive: true }, () => schedule('engine')),
    watch('scripts/build-engine.sh', () => schedule('engine')),
    watch('scripts/manifest.mjs', () => schedule('engine')),
  ];

  const shutdown = async () => {
    if (timer) clearTimeout(timer);
    for (const w of watchers) w.close();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
