/* ITNSA 서비스 워커 — 폰/PC에 "앱 설치"가 가능하게 하고, 화면 파일(JS·CSS·아이콘)을 저장해 두어 다시 열 때 빠르게 한다.
   학습 데이터·로그인·API는 저장하지 않고 항상 서버에서 받는다. */
const CACHE = "itnsa-static-v2"; // 이름을 바꾸면 예전 캐시(잠깐 쓴 N·점선 S 아이콘 포함)를 지운다

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 빌드할 때마다 이름이 바뀌는 화면 파일·아이콘: 저장해 둔 것을 먼저 쓴다
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/pwa-icon/") || url.pathname === "/icon.svg") {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  // 화면 이동: 항상 서버에서 받고, 인터넷이 끊겼을 때만 안내 문구
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ITNSA</title><body style="font-family:sans-serif;padding:40px;text-align:center;background:#121211;color:#eee"><h2>인터넷 연결이 없어요</h2><p>연결되면 다시 열어 주세요.</p></body>',
            { headers: { "Content-Type": "text/html; charset=utf-8" } },
          ),
      ),
    );
  }
});
