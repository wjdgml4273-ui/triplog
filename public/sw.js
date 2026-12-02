// 서비스 워커: 앱 화면을 기기에 저장해 두고, 인터넷이 끊겨도 열리게 한다.
// 배포할 때(npm run build) 아래 VERSION과 ASSETS가 실제 파일 목록으로 채워진다.
//   → 설치하는 순간 모든 화면 파일을 미리 받아 두므로, 한 번도 안 연 화면도 오프라인에서 열린다.
const VERSION = 'dev';
const ASSETS = [];
const SHELL = `shell-${VERSION}`;
const RUNTIME = `runtime-${VERSION}`;
const PHOTOS = 'photos-v1'; // 사진은 버전이 바뀌어도 유지 (구글 사진 요청 = 유료 한도라서 한 번만 받는다)
const PHOTO_MAX = 600;
const SHELL_FILES = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png', ...ASSETS];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== RUNTIME && k !== PHOTOS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isPhoto = (url) =>
  (url.hostname === 'places.googleapis.com' && url.pathname.endsWith('/media'))
  || /(^|\.)googleusercontent\.com$/.test(url.hostname)
  || url.hostname === 'upload.wikimedia.org'
  || url.hostname === 'flagcdn.com';

async function trimPhotos(cache) {
  const keys = await cache.keys();
  if (keys.length > PHOTO_MAX) await Promise.all(keys.slice(0, keys.length - PHOTO_MAX).map((k) => cache.delete(k)));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 사진: 저장본이 있으면 네트워크에 안 간다 (오래된 것부터 지움)
  if (isPhoto(url)) {
    event.respondWith(
      caches.open(PHOTOS).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res && (res.ok || res.type === 'opaque')) { cache.put(req, res.clone()); trimPhotos(cache); }
        return res;
      })
    );
    return;
  }

  // Supabase·구글 API 등 데이터 요청은 여기서 다루지 않는다 (오프라인 데이터는 앱이 따로 저장).
  const cacheableCross = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !cacheableCross) return;
  if (url.pathname.startsWith('/api/')) return;

  // 페이지 이동: 네트워크 우선, 실패하면 저장된 화면
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { caches.open(SHELL).then((c) => c.put('/index.html', res.clone())); return res; })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // 나머지(스크립트·스타일·폰트·이미지): 저장본을 먼저 보여주고 뒤에서 갱신
  event.respondWith(
    caches.match(req).then((pre) => pre || caches.open(RUNTIME).then(async (cache) => {
      const cached = await cache.match(req);
      const fresh = fetch(req)
        .then((res) => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; })
        .catch(() => cached);
      return cached || fresh;
    }))
  );
});
