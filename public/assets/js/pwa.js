// public/assets/js/pwa.js — تسجيل Service Worker
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;

  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .then(function (reg) {
        console.log('[PWA] SW registered:', reg.scope);
        // التحقق من تحديثات
        setInterval(function () { reg.update().catch(function () {}); }, 60 * 60 * 1000);
      })
      .catch(function (err) {
        console.warn('[PWA] SW registration failed:', err);
      });
  });

  // عند تثبيت SW جديد — أبلغ المستخدم
  navigator.serviceWorker.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'SW_UPDATED') {
      console.log('[PWA] New version available. Refresh to update.');
    }
  });
})();