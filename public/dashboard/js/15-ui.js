/**
 * 15-ui.js — تحسينات الواجهة
 *  1) حقول النص الطويلة (textarea) تتوسع تلقائياً حتى حد أقصى ثم تظهر لها شريط تمرير
 *  2) نظام النشاط الحقيقي: نبضة كل 30 ثانية فقط والصفحة ظاهرة ومركَّز عليها
 */
(function(){
  'use strict';

  /* ---------- 1) الحقول الذكية ---------- */
  var MAX_HEIGHT = 220;

  function grow(el) {
    if (!el || el.tagName !== 'TEXTAREA') return;
    el.style.height = 'auto';
    var h = el.scrollHeight;
    // حدّ أدنى = ارتفاع الصفوف المحددة
    el.style.height = Math.min(Math.max(h, 0), MAX_HEIGHT) + 'px';
    el.style.overflowY = h > MAX_HEIGHT ? 'auto' : 'hidden';
  }

  function growAll(root) {
    (root || document).querySelectorAll('textarea').forEach(grow);
  }

  document.addEventListener('input', function(e) {
    if (e.target && e.target.tagName === 'TEXTAREA') grow(e.target);
  });

  // عند فتح أي نافذة (قد تُملأ الحقول برمجياً قبل ظهورها)
  var obs = new MutationObserver(function(muts) {
    for (var i = 0; i < muts.length; i++) {
      var t = muts[i].target;
      if (t.classList && t.classList.contains('modal') && t.classList.contains('show')) {
        setTimeout(function() { growAll(t); }, 30);
        setTimeout(function() { growAll(t); }, 250);
      }
    }
  });
  function startObserver() {
    obs.observe(document.body, { attributes: true, attributeFilter: ['class'], subtree: true });
    growAll();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();

  window.addEventListener('resize', function() { growAll(); });

  /* ---------- 2) النشاط الحقيقي (Presence) ---------- */
  var timer = null;
  var pageName = 'dashboard';
  var lastPing = 0;

  function isActive() {
    return document.visibilityState === 'visible' && (typeof document.hasFocus !== 'function' || document.hasFocus());
  }

  function ping(force) {
    if (!force && !isActive()) return;
    var now = Date.now();
    if (!force && now - lastPing < 20000) return;
    lastPing = now;
    try {
      fetch('/api/presence/ping', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: pageName }),
        keepalive: true
      }).catch(function(){});
    } catch (e) {}
  }

  Tico.presence = {
    start: function(page) {
      pageName = page || 'dashboard';
      ping(true);
      if (timer) clearInterval(timer);
      timer = setInterval(function() { ping(false); }, 30000);
      document.addEventListener('visibilitychange', function() { if (isActive()) ping(true); });
      window.addEventListener('focus', function() { ping(true); });
    }
  };

  console.log('[Tico] 15-ui loaded');
})();