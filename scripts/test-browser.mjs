import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
const run = (command, args, options = {}) =>
  new Promise((res, rej) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.on('error', rej);
    child.on('exit', (code) =>
      code === 0 ? res() : rej(new Error(`${command} exited ${code}`)),
    );
  });
const port = await new Promise((res) => {
  const server = createServer();
  server.listen(0, '127.0.0.1', () => {
    const p = server.address().port;
    server.close(() => res(p));
  });
});
const token = randomBytes(32).toString('hex');
const relay = spawn(process.execPath, ['proxy/server.mjs'], {
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env,
    PROXY_TOKEN: token,
    SITE_ORIGIN: 'http://127.0.0.1:4173',
    LISTEN_HOST: '127.0.0.1',
    PORT: String(port),
  },
});
try {
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      ready = (await fetch(`http://127.0.0.1:${port}/healthz`)).ok;
    } catch {}
    if (ready) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!ready) throw new Error('Network relay did not start');
  await run('npx', ['playwright', 'test'], {
    env: {
      ...process.env,
      E2E_PROXY: `ws://127.0.0.1:${port}/wisp/?token=${token}`,
    },
  });
} finally {
  relay.kill('SIGTERM');
}
