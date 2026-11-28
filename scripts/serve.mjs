import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.gz': 'application/gzip',
};

const RELOAD_SCRIPT = `<script>
(() => {
  const es = new EventSource('/__dev/events');
  es.addEventListener('reload', async () => {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('arch-shell-')).map((k) => caches.delete(k)),
      );
    }
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    }
    location.reload();
  });
})();
</script>`;

function securityHeaders() {
  return process.env.PAGES_MODE === '1'
    ? {}
    : {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cross-Origin-Resource-Policy': 'same-origin',
      };
}

/**
 * Start the static HTTP server for `dist/`, optionally with SSE live reload.
 */
export function startServer({
  liveReload = false,
  port = Number(process.env.PORT || 4173),
} = {}) {
  const root = resolve('dist');
  const indexFile = resolve(root, 'index.html');
  const clients = new Set();

  const server = createServer(async (req, res) => {
    try {
      let path = decodeURIComponent(
        new URL(req.url, 'http://localhost').pathname,
      );
      if (liveReload && path === '/__dev/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          ...securityHeaders(),
        });
        res.write(': connected\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (path.endsWith('/')) path += 'index.html';
      const file = resolve(root, '.' + path);
      if (!file.startsWith(root + sep)) {
        res.writeHead(403).end();
        return;
      }
      const info = await stat(file);
      if (!info.isFile()) throw new Error('Not a file');

      if (liveReload && file === indexFile && process.env.PAGES_MODE !== '1') {
        const html = (await readFile(file, 'utf8')).replace(
          '</body>',
          `${RELOAD_SCRIPT}</body>`,
        );
        const body = Buffer.from(html, 'utf8');
        res.writeHead(200, {
          'Content-Type': mime['.html'],
          'Content-Length': body.byteLength,
          ...securityHeaders(),
          'Cache-Control': 'no-cache',
        });
        if (req.method === 'HEAD') res.end();
        else res.end(body);
        return;
      }

      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Content-Length': info.size,
        ...securityHeaders(),
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
    }
  });

  server.listen(port, '127.0.0.1', () =>
    console.log(`Local: http://127.0.0.1:${port}`),
  );

  return {
    server,
    broadcastReload() {
      for (const client of clients) client.write('event: reload\ndata: 1\n\n');
    },
    close() {
      for (const client of clients) client.end();
      clients.clear();
      return new Promise((resolveClose) => server.close(resolveClose));
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  startServer();
}
