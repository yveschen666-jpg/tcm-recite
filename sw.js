/* 中医经典背诵 · 离线缓存（stale-while-revalidate）
   首次打开后整站入缓存；之后秒开、断网可用；
   线上新版在后台自动拉取，下次打开生效。 */
var CACHE = "tcm-recite-v1";
var PRECACHE = ["./index.html", "./manifest.json", "./apple-touch-icon.png", "./icon-192.png", "./icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) { return c.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* 写入守卫：只允许比缓存中已有版本更新（按服务器 Last-Modified）
   的响应写缓存，防止并发/跨实例的慢响应把新内容盖回旧版 */
function putIfNewer(cache, key, res) {
  return cache.match(key, { ignoreSearch: true }).then(function (old) {
    if (old) {
      var a = Date.parse(old.headers.get("last-modified") || "");
      var b = Date.parse(res.headers.get("last-modified") || "");
      if (a && b && a > b) return;
    }
    return cache.put(key, res.clone());
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var key = req.mode === "navigate" ? "./index.html" : req;
  /* 后台更新：无论是否命中缓存都联网拉一份新的写入缓存；
     waitUntil 保证 SW 不被提前终止 */
  var update = caches.open(CACHE).then(function (cache) {
    /* no-cache：绕过浏览器 HTTP 缓存强制向服务器校验，
       保证线上新版及时入缓存；无更新时仅一次 304 轻量校验 */
    return fetch(req, { cache: "no-cache" }).then(function (res) {
      if (res && res.ok) return putIfNewer(cache, key, res).then(function () { return res; });
      return res;
    }).catch(function () { return null; });
  });
  e.waitUntil(update);
  e.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(key, { ignoreSearch: true });
    }).then(function (cached) {
      return cached || update.then(function (res) { return res || Response.error(); });
    })
  );
});
