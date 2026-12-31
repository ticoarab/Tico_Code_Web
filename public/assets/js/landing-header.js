/* رأس صفحات الهبوط: ملف واحد لكل الصفحات */
(function () {
  'use strict';
  var C = window.TICO_CONFIG;
  /* الإعداد الموحد. احذف أو أضف أي رابط أو زر من هنا */
  var DEFAULT = {
    logo: true,
    name: true,
    themeButton: true,
    links: [
      ['/', 'الرئيسية', 'home'], ['/#export', 'التصدير', 'package'], ['/#features', 'المميزات', 'sparkles'],
      ['/#steps', 'الخطوات', 'list-checks'], ['/pricing', 'الأسعار', 'tag'], ['/help', 'المساعدة', 'book-open'],
      ['/faq', 'الأسئلة', 'circle-help'], ['/contact', 'تواصل', 'mail']
    ],
    buttons: [ // [الرابط، النص، الأيقونة، لمن يظهر: guest أو user، الشكل]
      ['/login', 'دخول', 'log-in', 'guest', ''],
      ['/signup', 'حساب جديد', 'user-plus', 'guest', 'tl-main'],
      ['/dashboard', 'مساحة العمل', 'layout-dashboard', 'user', 'tl-main']
    ]
  };
  /* تخصيص صفحة معينة، مثال: '/terms': { buttons: [] } */
  var PAGES = {};

  var me = document.currentScript;
  var path = location.pathname.replace(/\.html$/, '').replace(/\/index$/, '/') || '/';
  var cfg = Object.assign({}, DEFAULT, PAGES[path]);
  function icon(n) { return '<i data-lucide="' + n + '"></i>'; }
  var head = document.createElement('header');
  head.className = 'tl-header';
  head.id = me.getAttribute('data-id') || 'siteHeader';
  head.innerHTML =
    '<div class="tl-inner"><a class="tl-brand" href="/">' +
    (cfg.logo ? '<img src="' + C.logo + '" alt="" width="40" height="40">' : '') +
    (cfg.name ? '<span><b>' + C.names.ar + '</b><small>' + C.names.en + '</small></span>' : '') +
    '</a><nav class="tl-nav" aria-label="القائمة الرئيسية">' +
    cfg.links.map(function (l) {
      return '<a href="' + l[0] + '"' + (l[0] === path ? ' aria-current="page"' : '') + '>' + icon(l[2]) + l[1] + '</a>';
    }).join('') +
    '</nav><div class="tl-actions">' +
    (cfg.themeButton ? '<button type="button" class="tl-btn" id="themeToggle" aria-label="تبديل المظهر">' + icon('sun-moon') + '</button>' : '') +
    cfg.buttons.map(function (b) {
      return '<a class="tl-btn ' + b[4] + '" data-who="' + b[3] + '" href="' + b[0] + '"' + (b[3] === 'user' ? ' hidden' : '') + '>' + icon(b[2]) + '<span>' + b[1] + '</span></a>';
    }).join('') +
    '<button type="button" class="tl-btn tl-menu" id="hamburgerBtn" aria-label="القائمة" aria-expanded="false">' + icon('menu') + '</button></div></div>';
  me.parentNode.insertBefore(head, me);

  window.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.tl-header button');
    if (!t) return;
    e.stopPropagation(); // حتى لا تعالج سكربتات الصفحة القديمة الزر مرة ثانية
    if (t.id === 'themeToggle') {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (x) {}
    } else {
      t.setAttribute('aria-expanded', String(head.classList.toggle('open')));
    }
  }, true);
  head.querySelector('.tl-nav').addEventListener('click', function () { head.classList.remove('open'); });

  fetch('/api/check-session', { credentials: 'include' }).then(function (r) { return r.json(); }).then(function (d) {
    if (!d.loggedIn) return;
    head.querySelectorAll('[data-who]').forEach(function (a) { a.hidden = a.getAttribute('data-who') !== 'user'; });
  }).catch(function () {});
  window.addEventListener('load', function () { if (window.lucide) window.lucide.createIcons(); });
})();
