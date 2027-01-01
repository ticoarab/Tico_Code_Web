// public/sw.js — Service Worker v1.0.0
// استراتيجيات: Cache-First للأصول، Network-First للـ HTML، Skip للـ API
'use strict';

const CACHE_VERSION = 'v1.6.0';
const CACHE_NAME = 'tico-code-' + CACHE_VERSION;

const PRECACHE_ASSETS = [
  '/',
  '/manifest.json',
  '/assets/css/app.css',
  '/assets/js/smart-session.js',
  '/assets/js/toast.js',
  '/assets/js/modal.js',
  '/assets/logo.png'
];

// ---------- INSTALL ----------
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS).catch((err) => {
        console.warn('[SW] Precache partial fail:', err);
      }))
      .then(() => self.skipWaiting())
  );
});

// ---------- ACTIVATE ----------
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((k) => k.startsWith('tico-code-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// ---------- FETCH ----------
self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // فقط GET
  if (req.method !== 'GET') return;
  // فقط same-origin
  if (url.origin !== self.location.origin) return;
  // تجاهل API
  if (url.pathname.startsWith('/api/')) return;
  // تجاهل dev tools
  if (url.pathname.startsWith('/__')) return;

  // ملفات الواجهة (الإدارة/لوحة التحكم/المحرر): الشبكة أولاً حتى لا تبقى نسخ قديمة بعد كل نشر
  if (/^\/(admin|dashboard|editor)\//.test(url.pathname) && /\.(css|js)$/i.test(url.pathname)) {
    event.respondWith(networkFirstAsset(req));
    return;
  }

  // ملف المتغيرات والرأس وتنسيقه: الشبكة أولاً حتى يظهر أي تعديل فوراً
  if (/^\/assets\/(js\/(site-config|landing-header|landing-footer)\.js|css\/landing\.css)$/.test(url.pathname)) {
    event.respondWith(networkFirstAsset(req));
    return;
  }

  // أصول ثابتة → Cache-First
  if (/\.(css|js|png|jpg|jpeg|gif|svg|woff2?|ttf|ico|webp)$/i.test(url.pathname)) {
    event.respondWith(cacheFirst(req));
    return;
  }

  // صفحات HTML → Network-First
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(networkFirstHTML(req));
    return;
  }

  // الباقي → Stale-While-Revalidate
  event.respondWith(staleWhileRevalidate(req));
});

// ---------- STRATEGIES ----------
async function cacheFirst(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  if (cached) return cached;
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    return new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function networkFirstAsset(req) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const cached = await cache.match(req);
    return cached || new Response('', { status: 503, statusText: 'Offline' });
  }
}

async function networkFirstHTML(req) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const res = await fetch(req);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (e) {
    const cached = await cache.match(req);
    if (cached) return cached;
    // Offline fallback
    return new Response(
      '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>غير متصل — تيكو كود</title>' +
      '<style>body{font-family:Tajawal,system-ui,sans-serif;background:#eef4fb;color:#0a1a2b;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px;text-align:center}' +
      '.box{max-width:420px;background:#fff;border-radius:20px;padding:40px 28px;box-shadow:0 8px 24px rgba(11,59,92,.1)}' +
      'h1{font-size:1.4rem;margin:0 0 12px;color:#0b3b5c}' +
      'p{color:#4a6076;line-height:1.7;margin:0 0 20px}' +
      'a{display:inline-block;padding:12px 24px;background:linear-gradient(135deg,#1ed760,#17b854);color:#fff;border-radius:999px;text-decoration:none;font-weight:800}' +
      '</style></head><body><div class="box">' +
      '<h1>🌐 أنت غير متصل</h1>' +
      '<p>لا يمكن عرض هذه الصفحة الآن. تحقق من اتصالك بالإنترنت ثم حاول مجدداً.</p>' +
      '<a href="/">العودة للرئيسية</a></div></body></html>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(req);
  const fetchPromise = fetch(req)
    .then((res) => {
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => cached);
  return cached || fetchPromise;
}

// ---------- MESSAGE ----------
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});