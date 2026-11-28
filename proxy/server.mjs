import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { server as wisp } from '@mercuryworkshop/wisp-js/server';

const {
  PROXY_TOKEN,
  SITE_ORIGIN,
  MAX_SESSIONS = '4',
  PORT = '8080',
} = process.env;
const origins = new Set(
  (SITE_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
if (!PROXY_TOKEN || PROXY_TOKEN.length < 32 || !origins.size)
  throw new Error('Set PROXY_TOKEN (32+ characters) and SITE_ORIGIN');
const limit = Number(MAX_SESSIONS);
if (!Number.isSafeInteger(limit) || limit < 1)
  throw new Error('Invalid MAX_SESSIONS');
const hash = (text) => createHash('sha256').update(text).digest();
const secret = hash(PROXY_TOKEN);
wisp.options.stream_limit_total = 256;
let sessions = 0;
const server = createServer((req, res) =>
  res.writeHead(req.url === '/healthz' ? 200 : 404).end(),
);
server.on('upgrade', (req, socket, head) => {
  const url = URL.parse(req.url, 'http://localhost');
  if (
    url?.pathname !== '/wisp/' ||
    !origins.has(req.headers.origin) ||
    !timingSafeEqual(secret, hash(url.searchParams.get('token') || ''))
  ) {
    socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    return;
  }
  if (sessions >= limit) {
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
    return;
  }
  sessions++;
  socket.once('close', () => sessions--);
  req.url = url.pathname;
  wisp.routeRequest(req, socket, head);
});
server.listen(Number(PORT), process.env.LISTEN_HOST || '0.0.0.0');
