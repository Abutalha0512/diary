// Keeps the whole app on the device so it opens without a connection.
// VERSION is written by `npm run stamp`; run it after changing any file listed here.
const VERSION = '57578a94cb';
const FILES = [
  './', 'manifest.webmanifest', 'css/diary.css', 'data/words.txt',
  'js/app.js', 'js/backup.js', 'js/book.js', 'js/bytes.js', 'js/cover.js', 'js/editor.js', 'js/native.js', 'js/oldvoices.js', 'js/pads.js', 'js/pages.js',
  'js/prompts.js', 'js/store.js', 'js/typos.js', 'js/ui.js', 'js/vault.js', 'js/voice.js', 'js/words.js',
  'fonts/script.woff2', 'fonts/serif.woff2', 'fonts/serif-italic.woff2', 'fonts/mono.woff2', 'fonts/caveat.woff2',
  'art/sprig.svg', 'art/leaves.webp', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];
const CACHE = `diary-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('diary-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const wanted = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(wanted, { ignoreSearch: true })) || fetch(e.request)));
});
