// 홈 화면 설치용 최소 서비스 워커 — 아무것도 저장(캐시)하지 않는다. 등록: src/lib/tenant/client.ts.
// 나중에 푸시 알림(push·notificationclick)을 여기에 붙인다.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
