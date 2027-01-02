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
  /* ===== تخصيص كل صفحة باسم ملفها (بدون .html) =====
     الصفحة غير المذكورة تأخذ DEFAULT كاملاً. أمثلة:
       contact: { links: ['/', '/help', '/faq'] }   روابط محددة فقط
       terms:   { buttons: [], logo: false }        بدون أزرار أو شعار
       faq:     { extra: [['https://ticoarab.com', 'تيكو عرب', 'globe']] } */
  var PAGES = {
    index: {},
    pricing: {},
    help: {},
    faq: {},
    contact: {},
    terms: {},
    privacy: {},
    'html-to-apk': {},
    'html-to-exe': {}
  };

  var me = document.currentScript;
  var file = location.pathname.replace(/\.html$/, '').replace(/^\/|\/$/g, '') || 'index';
  var path = file === 'index' ? '/' : '/' + file;
  var cfg = Object.assign({}, DEFAULT, PAGES[file]);
  var links = cfg.links.concat(cfg.extra || []);
  if (PAGES[file] && PAGES[file].links) {
    links = PAGES[file].links.map(function (h) {
      return DEFAULT.links.filter(function (l) { return l[0] === h; })[0];
    }).filter(Boolean).concat(cfg.extra || []);
  }
  function icon(n) { return '<i data-lucide="' + n + '"></i>'; }
  var head = document.createElement('header');
  head.className = 'tl-header';
  head.id = me.getAttribute('data-id') || 'siteHeader';
  head.innerHTML =
    '<div class="tl-inner"><a class="tl-brand" href="/">' +
    (cfg.logo ? '<img src="' + C.logo + '" alt="" width="40" height="40">' : '') +
    (cfg.name ? '<span><b>' + C.names.ar + '</b><small>' + C.names.en + '</small></span>' : '') +
    '</a><nav class="tl-nav" aria-label="القائمة الرئيسية">' +
    '<button type="button" class="tl-btn tl-drawer-only" data-act="close">' + icon('x') + '<span>إغلاق القائمة</span></button>' +
    links.map(function (l) {
      return '<a href="' + l[0] + '">' + icon(l[2]) + l[1] + '</a>';
    }).join('') +
    (cfg.themeButton ? '<button type="button" class="tl-btn tl-drawer-only" data-act="theme">' + icon('sun-moon') + '<span></span></button>' : '') +
    '</nav><div class="tl-shade" data-act="close"></div><div class="tl-actions">' +
    (cfg.themeButton ? '<button type="button" class="tl-btn" id="themeToggle" aria-label="تبديل المظهر">' + icon('sun-moon') + '</button>' : '') +
    cfg.buttons.map(function (b) {
      return '<a class="tl-btn ' + b[4] + '" data-who="' + b[3] + '" href="' + b[0] + '"' + (b[3] === 'user' ? ' hidden' : '') + '>' + icon(b[2]) + '<span>' + b[1] + '</span></a>';
    }).join('') +
    '<button type="button" class="tl-btn tl-menu" id="hamburgerBtn" aria-label="القائمة" aria-expanded="false">' + icon('menu') + '</button></div></div>';
  me.parentNode.insertBefore(head, me);

  var menuBtn = head.querySelector('.tl-menu');
  var root = document.documentElement;
  function setOpen(open) {
    head.classList.toggle('open', open);
    root.classList.toggle('tl-lock', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  function themeLabel() {
    var span = head.querySelector('[data-act="theme"] span');
    if (span) span.textContent = root.getAttribute('data-theme') === 'dark' ? 'الوضع الفاتح' : 'الوضع الداكن';
  }
  themeLabel();
  new MutationObserver(themeLabel).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  window.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('.tl-header button, .tl-header .tl-shade');
    if (!t) return;
    e.stopPropagation(); // حتى لا تعالج سكربتات الصفحة القديمة الزر مرة ثانية
    if (t.id === 'themeToggle' || t.getAttribute('data-act') === 'theme') {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('theme', next); } catch (x) {}
    } else if (t.getAttribute('data-act') === 'close') {
      setOpen(false);
    } else if (t === menuBtn) {
      setOpen(!head.classList.contains('open'));
    }
  }, true);
  head.querySelector('.tl-nav').addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('resize', function () { if (window.innerWidth > 1100) setOpen(false); });

  /* الرابط النشط: الصفحة الحالية، أو القسم الظاهر أمامك */
  function mark(href) {
    head.querySelectorAll('.tl-nav a').forEach(function (a) {
      if (a.getAttribute('href') === href) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }
  var lock = 0;
  function spy() {
    if (Date.now() < lock) return;
    var current = path;
    head.querySelectorAll('.tl-nav a[href^="' + path + '#"]').forEach(function (a) {
      var section = document.getElementById(a.getAttribute('href').split('#')[1]);
      if (section && section.getBoundingClientRect().top < window.innerHeight * 0.35) current = a.getAttribute('href');
    });
    mark(current);
  }
  head.querySelector('.tl-nav').addEventListener('click', function (e) {
    var a = e.target.closest('a');
    if (a) { lock = Date.now() + 900; mark(a.getAttribute('href')); }
  });
  document.addEventListener('scroll', spy, true);
  window.addEventListener('load', spy);
  mark(path);

  fetch('/api/check-session', { credentials: 'include' }).then(function (r) { return r.json(); }).then(function (d) {
    if (!d.loggedIn) return;
    head.querySelectorAll('[data-who]').forEach(function (a) { a.hidden = a.getAttribute('data-who') !== 'user'; });
  }).catch(function () {});
  window.addEventListener('load', function () { if (window.lucide) window.lucide.createIcons(); });
})();
