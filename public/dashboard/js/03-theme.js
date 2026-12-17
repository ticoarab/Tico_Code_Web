/**
 * 03-theme.js — Theme management (light/dark/system)
 * - عند تغيير السمة: إشعار + إعادة رسم الصفحة الحالية (بدون إعادة تحميل)
 */
(function(){
  'use strict';

  var STORAGE_KEY = 'theme';

  Tico.theme = {
    getSystem: function() {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    },

    getStored: function() {
      try { return localStorage.getItem(STORAGE_KEY); } catch(e) { return null; }
    },

    getCurrent: function() {
      return document.documentElement.getAttribute('data-theme') || Tico.theme.getSystem();
    },

    apply: function(theme) {
      document.documentElement.setAttribute('data-theme', theme);

      var btn = document.getElementById('themeToggleBtn');
      if (btn) {
        btn.innerHTML = theme === 'dark'
          ? '<i data-lucide="sun"></i>'
          : '<i data-lucide="moon"></i>';
        Tico.refreshIcons();
      }

      var sel = document.getElementById('themeSelect');
      if (sel) {
        var stored = Tico.theme.getStored();
        sel.value = stored || 'system';
      }
    },

    toggle: function() {
      var cur = Tico.theme.getCurrent();
      var next = cur === 'dark' ? 'light' : 'dark';
      Tico.theme.set(next);
    },

    /**
     * Set theme + toast + re-render current page (soft refresh, keeps state)
     */
    set: function(theme) {
      if (theme === 'system') {
        try { localStorage.removeItem(STORAGE_KEY); } catch(e) {}
        Tico.theme.apply(Tico.theme.getSystem());
      } else {
        try { localStorage.setItem(STORAGE_KEY, theme); } catch(e) {}
        Tico.theme.apply(theme);
      }

      // Save preference to DB
      if (typeof Tico.savePreferences === 'function') {
        try { Tico.savePreferences(); } catch(e) {}
      }

      // Notification
      if (typeof Tico.toast === 'function') {
        Tico.toast('success', 'تم تغيير السمة', 2500);
      }

      // Soft re-render: re-apply current route without full page reload
      if (typeof Tico.router !== 'undefined' && Tico.router && typeof Tico.router.parseURL === 'function') {
        try {
          var parsed = Tico.router.parseURL(window.location.pathname);
          if (parsed && parsed.page) {
            setTimeout(function() {
              Tico.router.navigate(parsed.page, parsed.tab, { replace: true });
            }, 200);
          }
        } catch(e) {
          console.warn('[theme.set] re-render failed:', e);
        }
      }
    },

    init: function() {
      var stored = Tico.theme.getStored();
      Tico.theme.apply(stored || Tico.theme.getSystem());

      var btn = document.getElementById('themeToggleBtn');
      if (btn) btn.addEventListener('click', Tico.theme.toggle);

      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function(e) {
          if (!Tico.theme.getStored()) Tico.theme.apply(e.matches ? 'dark' : 'light');
        });
      } catch(e) {}

      console.log('[Tico] 03-theme loaded');
    }
  };
})();