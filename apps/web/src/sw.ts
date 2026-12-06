/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

declare const self: ServiceWorkerGlobalScope;

// 서비스 워커가 등록된 위치 = 앱 base ('/' 또는 '/onday/')
const BASE = new URL(self.registration.scope).pathname;

// vite-plugin-pwa(injectManifest)가 빌드 결과 목록을 주입한다
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Pretendard 글자 묶음: 처음 받을 때 저장해 두고 다음부터는 저장본 사용 (파일 이름에 해시가 있어 바뀌면 새 파일)
const FONT_CACHE = 'onday-fonts-v1';
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !/\/PretendardVariable[^/]*\.woff2$/.test(url.pathname)) return;
  event.respondWith(
    caches.open(FONT_CACHE).then(async (cache) => {
      const hit = await cache.match(event.request);
      if (hit) return hit;
      const res = await fetch(event.request);
      if (res.ok) void cache.put(event.request, res.clone());
      return res;
    }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// 주최자 대상 웹 푸시 (예: 새 신고 도착). 페이로드: { title, body, url }
self.addEventListener('push', (event) => {
  const data = (() => {
    try {
      return event.data?.json() as { title?: string; body?: string; url?: string };
    } catch {
      return { body: event.data?.text() };
    }
  })();
  event.waitUntil(
    self.registration.showNotification(data?.title ?? '온데이', {
      body: data?.body ?? '',
      icon: `${BASE}icons/icon-192.png`,
      badge: `${BASE}icons/icon-192.png`,
      data: { url: data?.url ?? `${BASE}host` },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string })?.url ?? `${BASE}host`;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const existing = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) {
        void existing.navigate(url);
        return existing.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
