import { RUNTIME_CACHE_NAME, SHELL_CACHE_PREFIX } from '../shared/constants';

declare const self: ServiceWorkerGlobalScope;
declare const __SHELL_VERSION__: string;
declare const __SHELL_FILES__: readonly string[];

const SHELL_CACHE = `${SHELL_CACHE_PREFIX}${__SHELL_VERSION__}`;

function isolated(response: Response): Response {
  if (response.status === 0) return response;
  const headers = new Headers(response.headers);
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function handleFetch(request: Request, url: URL): Promise<Response> {
  const runtime = await caches.open(RUNTIME_CACHE_NAME);
  if (url.pathname.endsWith('/runtime/manifest.json')) {
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
      return isolated(response);
    } catch (error) {
      const saved = await runtime.match(request);
      if (saved) return isolated(saved);
      throw error;
    }
  }
  const cachedRuntime = await runtime.match(request);
  if (cachedRuntime) return isolated(cachedRuntime);
  const shell = await caches.open(SHELL_CACHE);
  const cached =
    (await shell.match(request, { ignoreSearch: true })) ??
    (await caches.match(request));
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    return isolated(response);
  } catch (error) {
    if (cached) return isolated(cached);
    if (request.mode === 'navigate') {
      const index = await shell.match(
        new URL('./index.html', self.location.href).href,
      );
      if (index) return isolated(index);
    }
    throw error;
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(
        __SHELL_FILES__.map((file) => new Request(file, { cache: 'reload' })),
      );
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const oldShells = (await caches.keys()).filter(
        (name) => name.startsWith(SHELL_CACHE_PREFIX) && name !== SHELL_CACHE,
      );
      for (const name of oldShells.slice(0, -1)) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/__dev/')
  ) {
    return;
  }
  event.respondWith(handleFetch(request, url));
});
