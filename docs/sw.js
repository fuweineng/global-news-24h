// 全球24h — 简单 service worker（缓存版本 gn-v1）
'use strict';

var CACHE = 'gn-v3';
var STATIC_ASSETS = [
  './',
  './index.html',
  './css/style.css',
  './js/i18n.js',
  './js/app.v2.js',
  './map.html',
  './search.html',
  './sources.html',
  './more.html',
  './music.html',
  './js/map.js',
  './js/search.js',
  './js/sources.js',
  './js/more.js',
  './js/music.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 逐个缓存，单个失败不影响其它资源
      return Promise.all(STATIC_ASSETS.map(function (url) {
        return fetch(url, { cache: 'no-cache' }).then(function (res) {
          if (res && res.ok) return cache.put(url, res);
        }).catch(function () { /* 忽略单个失败 */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE) return caches.delete(key);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function isExcluded(url) {
  if (url.origin !== self.location.origin) return true;
  if (url.pathname.indexOf('/api/') === 0) return true;
  if (url.pathname === '/mcp' || url.pathname.indexOf('/mcp/') === 0) return true;
  if (url.pathname === '/sw.js' || url.pathname.lastIndexOf('/sw.js') !== -1) return true;
  return false;
}

function cachePut(request, res) {
  if (!res || !res.ok || res.status !== 200) return;
  var copy = res.clone();
  caches.open(CACHE).then(function (cache) {
    return cache.put(request, copy);
  }).catch(function () { /* 忽略缓存失败 */ });
}

function isHtmlOrJson(request, url) {
  if (request.mode === 'navigate') return true;
  var p = url.pathname.toLowerCase();
  return p === '/' || p.slice(-5) === '.html' || p.slice(-5) === '.json';
}

function isStaticAsset(url) {
  var p = url.pathname.toLowerCase();
  return p.slice(-4) === '.css' || p.slice(-3) === '.js';
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (isExcluded(url)) return;

  if (isHtmlOrJson(request, url)) {
    // 网络优先；成功才缓存，失败回退缓存
    event.respondWith(
      fetch(request).then(function (res) {
        if (res && res.ok) cachePut(request, res);
        return res;
      }).catch(function () {
        return caches.match(request).then(function (cached) {
          if (cached) return cached;
          if (request.mode === 'navigate') return caches.match('./index.html');
          return new Response('', { status: 503, statusText: 'Offline' });
        });
      })
    );
    return;
  }

  if (isStaticAsset(url)) {
    // 缓存优先；未命中再请求网络，成功才写入缓存
    event.respondWith(
      caches.match(request).then(function (cached) {
        if (cached) return cached;
        return fetch(request).then(function (res) {
          if (res && res.ok) cachePut(request, res);
          return res;
        });
      })
    );
  }
});
