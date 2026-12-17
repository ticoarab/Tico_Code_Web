/**
 * admin-boot.js — الإقلاع: التحقق من صلاحية المشرف ثم تشغيل اللوحة
 * ملاحظة أمنية: هذا التحقق لتجربة المستخدم فقط. الحماية الحقيقية في الخادم:
 * كل مسارات /api/admin و /api/admin2 تتحقق من is_admin في قاعدة البيانات عند كل طلب.
 */
(function(){
  'use strict';
  var A = window.Admin;

  function applyTheme(t) {
    document.documentElement.setAttribute('data-theme', t);
    var b = A.$('#admThemeBtn');
    if (b) { b.innerHTML = '<i data-lucide="' + (t === 'dark' ? 'sun' : 'moon') + '"></i>'; A.icons(); }
  }

  function initTheme() {
    var stored = null;
    try { stored = localStorage.getItem('theme'); } catch (e) {}
    var sys = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(stored || sys);
    A.$('#admThemeBtn').addEventListener('click', function() {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('theme', next); } catch (e) {}
      applyTheme(next);
    });
  }

  async function boot() {
    try {
      var chk = await A.api('admin/check');
      if (!chk || !chk.is_admin) { window.location.replace('/dashboard'); return; }
      A.me = chk;
    } catch (e) {
      // 401/403 يعالجها A.api بالتحويل؛ أي خطأ آخر نعرضه
      A.$('#admGate').innerHTML = '<div class="adm-gate-box"><p>تعذر التحقق من الصلاحيات: ' + A.esc(e.message) + '</p><button class="adm-btn primary" onclick="location.reload()">إعادة المحاولة</button></div>';
      return;
    }

    try {
      var ses = await A.api('check-session');
      if (ses && ses.user) {
        A.$('#admMeName').textContent = ses.user.username;
        A.$('#admMeAvatar').textContent = String(ses.user.username).charAt(0).toUpperCase();
      }
    } catch (e) {}

    A.$('#admGate').remove();
    A.$('#admApp').hidden = false;
    document.body.classList.remove('adm-booting');
    initTheme();
    A.icons();

    // التنقل بين الأقسام بدون إعادة تحميل
    document.addEventListener('click', function(e) {
      var a = e.target.closest('a[data-link]');
      if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
      var url = new URL(a.href, window.location.origin);
      if (url.origin !== window.location.origin) return;
      e.preventDefault();
      var m = url.pathname.replace(/\/+$/, '').match(/^\/admin(?:\/([a-z]+))?$/);
      A.navigate(m && m[1] ? m[1] : 'overview');
    });
    window.addEventListener('popstate', function() { A.render(A.parsePath()); });
    A.$('#admMenuBtn').addEventListener('click', A.openSidebar);
    A.$('#admBackdrop').addEventListener('click', A.closeSidebar);

    A.navigate(A.parsePath(), true);

    // عدّاد المتصلين في الهيدر
    async function pollOnline() {
      if (document.hidden) return;
      try { var r = await A.a2('presence'); A.$('#admOnlineCount').textContent = A.num(r.count); } catch (e) {}
    }
    pollOnline();
    setInterval(pollOnline, 30000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();