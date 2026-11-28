// @license magnet:?xt=urn:btih:cf05388f2679ee054f2beb29a391d25f4e673ac3&dn=gpl-2.0.txt GPL-2.0-or-later
const VERSION = '__SHELL_VERSION__';
const SHELL = __SHELL_FILES__;
const SHELL_CACHE = `arch-shell-${VERSION}`;
function isolated(response) {
  if (!response || response.status === 0) return response;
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
self.addEventListener('install', (event) => {
  // Activate only after all existing VM tabs close.
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL)),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys())
        if (name.startsWith('arch-shell-') && name !== SHELL_CACHE)
          await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request,
    url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/__dev/')
  )
    return;
  event.respondWith(
    (async () => {
      if (request.cache === 'no-cache') return isolated(await fetch(request));
      const runtime = await caches.open('arch-runtime-v2');
      if (url.pathname.endsWith('/runtime/manifest.json')) {
        try {
          return isolated(await fetch(request));
        } catch (e) {
          const saved = await runtime.match(request);
          if (saved) return isolated(saved);
          throw e;
        }
      }
      const cachedRuntime = await runtime.match(request);
      if (cachedRuntime) return isolated(cachedRuntime);
      const shell = await caches.open(SHELL_CACHE);
      const cached = await shell.match(request, { ignoreSearch: true });
      if (cached) return isolated(cached);
      try {
        return isolated(await fetch(request));
      } catch (e) {
        if (request.mode === 'navigate') {
          const index = await shell.match(
            new URL('./index.html', self.location).href,
          );
          if (index) return isolated(index);
        }
        throw e;
      }
    })(),
  );
});
// @license-end
