/*
 * 서비스 워커: 게임 파일을 통째로 저장해 두고 오프라인에서도 실행한다.
 * tools/build.js 가 VERSION 과 FILES 를 채워 dist/sw.js 로 만든다.
 * 파일이 하나라도 바뀌면 VERSION 이 달라져 전체를 새로 받으므로, 옛 파일과 새 파일이 섞이지 않는다.
 */
const PREFIX = 'dice-three-';
const VERSION = PREFIX + 'c42f2d9f52';
const FILES = [
  "./",
  "manifest.webmanifest",
  "css/style.css",
  "js/audio.js",
  "js/core.js",
  "js/game.js",
  "js/lobby.js",
  "js/online.js",
  "js/pwa.js",
  "js/ranks.js",
  "js/replay.js",
  "js/stages.js",
  "js/view.js",
  "assets/blocks.webp",
  "assets/dice.webp",
  "assets/hero.webp",
  "assets/icon-180.png",
  "assets/icon-192.png",
  "assets/icon-512.png",
  "assets/icon-maskable.png",
  "assets/tray.webp"
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const root = new URL('./', location).pathname;
  const page = url.pathname === root || url.pathname === root + 'index.html';
  e.respondWith(caches.open(VERSION)
    .then(c => c.match(page ? './' : e.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});
