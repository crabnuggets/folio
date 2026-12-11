// Folio's service worker. The build fills in the two placeholders and writes dist/sw.js.
// It keeps the app shell only: the page, its scripts, styles and fonts. It never answers
// or stores an API, sign-in or MCP request, so no amount, token or key is ever cached.
const SHELL = '__SHELL__';
const CACHE = 'folio-shell-__VERSION__';
// The paths the Go server keeps for itself (static.go), plus its sign-in configuration.
const reserved = ['/api', '/healthz', '/readyz', '/mcp', '/.well-known', '/assets', '/auth/config'];

self.addEventListener('install', event => {
  // Fetch past the HTTP cache so the shell is the build this worker belongs to.
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('folio-shell-') && name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

// A new worker waits until the owner chooses to reload, because unsaved edits live in the page.
self.addEventListener('message', event => { if (event.data === 'activate') void self.skipWaiting(); });

const isPage = path => !reserved.some(prefix => path === prefix || path.startsWith(`${prefix}/`)) && !/\.[^/]+\/?$/.test(path);
const fromShell = async (path, request) => await (await caches.open(CACHE)).match(path) ?? fetch(request);

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') { if (isPage(url.pathname)) event.respondWith(fromShell('/index.html', request)); return; }
  if (SHELL.includes(url.pathname)) event.respondWith(fromShell(url.pathname, request));
});
