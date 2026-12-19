/**
 * admin-core.js — نواة لوحة المشرف: أدوات + API + نوافذ + راوتر
 */
(function(){
  'use strict';

  var A = window.Admin = {
    me: null,
    pages: {},
    current: null,
    timers: []
  };

  /* ============================================================
     أدوات عامة
     ============================================================ */
  A.$ = function(sel, root) { return (root || document).querySelector(sel); };
  A.$$ = function(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  A.esc = function(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  A.icons = function() {
    if (window.lucide && window.lucide.createIcons) { try { window.lucide.createIcons(); } catch (e) {} }
  };

  A.num = function(n) { return new Intl.NumberFormat('en-US').format(Number(n) || 0); };

  A.money = function(cents, currency) {
    var v = (Number(cents) || 0) / 100;
    var sym = !currency || String(currency).toLowerCase() === 'usd' ? '$' : String(currency).toUpperCase() + ' ';
    return sym + v.toFixed(v % 1 === 0 ? 0 : 2);
  };

  A.bytes = function(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1048576).toFixed(2) + ' MB';
  };

  A.parseDate = function(v) {
    if (!v) return null;
    var s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  };

  var MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
  A.date = function(v) {
    var d = A.parseDate(v);
    if (!d) return '—';
    return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  };
  A.dateTime = function(v) {
    var d = A.parseDate(v);
    if (!d) return '—';
    var hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
    return A.date(v) + ' — ' + hh + ':' + mm;
  };
  A.ago = function(v) {
    var d = A.parseDate(v);
    if (!d) return 'لا يوجد';
    var diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 60) return 'الآن';
    if (diff < 3600) return 'منذ ' + Math.floor(diff / 60) + ' دقيقة';
    if (diff < 86400) return 'منذ ' + Math.floor(diff / 3600) + ' ساعة';
    if (diff < 2592000) return 'منذ ' + Math.floor(diff / 86400) + ' يوم';
    return A.date(v);
  };

  A.debounce = function(fn, ms) {
    var t = null;
    return function() {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function() { fn.apply(self, args); }, ms);
    };
  };

  A.planLabel = function(p) { return p === 'pro' ? 'Pro' : (p === 'business' ? 'Business' : 'مجانية'); };
  A.billingLabel = function(b) { return b === 'yearly' ? 'سنوي' : (b === 'monthly' ? 'شهري' : ''); };

  A.avatar = function(name, online, size) {
    var ch = A.esc(String(name || '?').charAt(0).toUpperCase());
    return '<span class="adm-avatar ' + (size || '') + '">' + ch +
      (online === true ? '<i class="adm-dot on" title="نشط الآن"></i>' : (online === false ? '<i class="adm-dot" title="غير نشط"></i>' : '')) +
      '</span>';
  };

  /* ============================================================
     Toast
     ============================================================ */
  A.toast = function(type, msg, ms) {
    var box = A.$('#admToasts');
    if (!box) return;
    var el = document.createElement('div');
    el.className = 'adm-toast ' + type;
    var icon = { success: 'check-circle-2', error: 'x-circle', warning: 'alert-triangle', info: 'info' }[type] || 'info';
    el.innerHTML = '<i data-lucide="' + icon + '"></i><span>' + A.esc(msg) + '</span>';
    box.appendChild(el);
    A.icons();
    setTimeout(function() {
      el.classList.add('out');
      setTimeout(function() { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, ms || 3200);
  };

  /* ============================================================
     API
     ============================================================ */
  A.api = async function(path, opts) {
    opts = opts || {};
    var init = {
      method: opts.method || 'GET',
      credentials: 'include',
      headers: { 'Accept': 'application/json' }
    };
    if (opts.body !== undefined) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    var res, data = null;
    try { res = await fetch('/api/' + path, init); }
    catch (e) { var ne = new Error('تعذر الاتصال بالخادم'); ne.network = true; throw ne; }
    try { data = await res.json(); } catch (e) {}
    if (res.status === 401 || (data && data.code === 'not_authenticated')) {
      window.location.replace('/login?redirect=' + encodeURIComponent(window.location.pathname));
      throw new Error('غير مسجل');
    }
    if (res.status === 403 && data && (data.code === 'not_admin' || data.code === 'account_banned')) {
      window.location.replace('/dashboard');
      throw new Error('غير مصرح');
    }
    if (!res.ok || (data && data.success === false)) {
      var err = new Error((data && data.message) || ('خطأ ' + res.status));
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  };
  A.a2 = function(path, opts) { return A.api('admin2/' + path, opts); };

  /* ============================================================
     النوافذ (Modal stack) — لا تُغلق بالنقر خارجها، فقط X أو ESC
     ============================================================ */
  var stack = [];

  A.modal = function(opts) {
    // opts: { title, icon, size:'sm'|'md'|'lg'|'xl', body(html), footer(html), onOpen(el), onClose() }
    var root = A.$('#admModalRoot');
    var ov = document.createElement('div');
    ov.className = 'adm-modal-ov';
    ov.innerHTML =
      '<div class="adm-modal ' + (opts.size || 'md') + '" role="dialog" aria-modal="true">' +
        '<div class="adm-modal-head">' +
          '<h3>' + (opts.icon ? '<i data-lucide="' + opts.icon + '"></i>' : '') + '<span>' + A.esc(opts.title || '') + '</span></h3>' +
          '<button class="adm-icon-btn" data-close aria-label="إغلاق"><i data-lucide="x"></i></button>' +
        '</div>' +
        '<div class="adm-modal-body">' + (opts.body || '') + '</div>' +
        (opts.footer ? '<div class="adm-modal-foot">' + opts.footer + '</div>' : '') +
      '</div>';
    root.appendChild(ov);
    document.body.classList.add('adm-modal-open');
    var api = {
      el: ov,
      body: A.$('.adm-modal-body', ov),
      foot: A.$('.adm-modal-foot', ov),
      setTitle: function(t) { var s = A.$('.adm-modal-head h3 span', ov); if (s) s.textContent = t; },
      close: function() {
        var i = stack.indexOf(api);
        if (i !== -1) stack.splice(i, 1);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (!stack.length) document.body.classList.remove('adm-modal-open');
        if (typeof opts.onClose === 'function') opts.onClose();
      }
    };
    A.$('[data-close]', ov).addEventListener('click', api.close);
    stack.push(api);
    A.icons();
    requestAnimationFrame(function() { ov.classList.add('show'); });
    if (typeof opts.onOpen === 'function') opts.onOpen(api);
    return api;
  };

  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && stack.length) { stack[stack.length - 1].close(); e.preventDefault(); }
  });

  A.confirm = function(opts) {
    // opts: { title, message, confirmText, danger, onConfirm() async }
    return new Promise(function(resolve) {
      var done = false;
      var m = A.modal({
        title: opts.title || 'تأكيد',
        icon: opts.danger ? 'alert-triangle' : 'help-circle',
        size: 'sm',
        body: '<p class="adm-confirm-msg">' + opts.message + '</p>',
        footer:
          '<button class="adm-btn ghost" data-act="no">إلغاء</button>' +
          '<button class="adm-btn ' + (opts.danger ? 'danger' : 'primary') + '" data-act="yes">' + A.esc(opts.confirmText || 'تأكيد') + '</button>',
        onClose: function() { if (!done) resolve(false); }
      });
      A.$('[data-act="no"]', m.el).addEventListener('click', function() { done = true; m.close(); resolve(false); });
      A.$('[data-act="yes"]', m.el).addEventListener('click', async function() {
        var btn = this;
        btn.disabled = true;
        try {
          if (typeof opts.onConfirm === 'function') await opts.onConfirm();
          done = true; m.close(); resolve(true);
        } catch (e) {
          btn.disabled = false;
          A.toast('error', e.message || 'فشل');
        }
      });
    });
  };

  /** نافذة إدخال نص (بديل prompt المتصفح) */
  A.prompt = function(opts) {
    return new Promise(function(resolve) {
      var done = false;
      var m = A.modal({
        title: opts.title || 'إدخال', icon: opts.icon || 'pencil', size: 'sm',
        body: '<div class="adm-form"><label>' + A.esc(opts.label || '') + '<input id="admPromptInput" dir="' + (opts.dir || 'rtl') + '" value="' + A.esc(opts.value || '') + '" maxlength="' + (opts.max || 200) + '" /></label></div>',
        footer: '<button class="adm-btn ghost" data-act="no">إلغاء</button><button class="adm-btn primary" data-act="ok">' + A.esc(opts.confirmText || 'موافق') + '</button>',
        onClose: function() { if (!done) resolve(null); }
      });
      var input = A.$('#admPromptInput', m.el);
      setTimeout(function() { input.focus(); }, 80);
      function ok() { done = true; var v = input.value.trim(); m.close(); resolve(v); }
      A.$('[data-act="ok"]', m.el).addEventListener('click', ok);
      A.$('[data-act="no"]', m.el).addEventListener('click', function() { done = true; m.close(); resolve(null); });
      input.addEventListener('keydown', function(e) { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
    });
  };

  /** يعطّل زراً أثناء تنفيذ عملية غير متزامنة */
  A.busy = async function(btn, fn) {
    if (btn) { btn.disabled = true; btn.classList.add('loading'); }
    try { return await fn(); }
    finally { if (btn) { btn.disabled = false; btn.classList.remove('loading'); } }
  };

  /* ============================================================
     الراوتر
     ============================================================ */
  var PAGES = ['overview', 'users', 'projects', 'plans', 'messages', 'security', 'notifications'];

  A.parsePath = function() {
    var p = window.location.pathname.replace(/\/+$/, '');
    var m = p.match(/^\/admin\/([a-z]+)$/);
    var page = m && PAGES.indexOf(m[1]) !== -1 ? m[1] : 'overview';
    return page;
  };

  A.navigate = function(page, replace) {
    var url = page === 'overview' ? '/admin' : '/admin/' + page;
    if (window.location.pathname.replace(/\/+$/, '') !== url) {
      try { history[replace ? 'replaceState' : 'pushState']({ page: page }, '', url); } catch (e) {}
    }
    A.render(page);
  };

  A.render = function(page) {
    A.timers.forEach(clearInterval);
    A.timers = [];
    A.current = page;
    A.$$('#admNav a[data-page]').forEach(function(a) { a.classList.toggle('active', a.getAttribute('data-page') === page); });
    A.closeSidebar();
    var main = A.$('#admMain');
    main.innerHTML = '<div class="adm-loading"><div class="spinner"></div></div>';
    window.scrollTo(0, 0);
    var mod = A.pages[page];
    if (mod && typeof mod.render === 'function') mod.render(main);
  };

  A.openSidebar = function() { A.$('#admSidebar').classList.add('open'); A.$('#admBackdrop').classList.add('show'); };
  A.closeSidebar = function() { A.$('#admSidebar').classList.remove('open'); A.$('#admBackdrop').classList.remove('show'); };

  /* ============================================================
     مكوّنات واجهة مشتركة
     ============================================================ */
  A.pagination = function(page, pages, total) {
    if (pages <= 1) return '<div class="adm-pager"><span class="adm-pager-info">' + A.num(total) + ' نتيجة</span></div>';
    var h = '<div class="adm-pager"><span class="adm-pager-info">' + A.num(total) + ' نتيجة — صفحة ' + page + ' من ' + pages + '</span><div class="adm-pager-btns">';
    h += '<button class="adm-btn ghost sm" data-pg="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + '><i data-lucide="chevron-right"></i> السابق</button>';
    h += '<button class="adm-btn ghost sm" data-pg="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + '>التالي <i data-lucide="chevron-left"></i></button>';
    h += '</div></div>';
    return h;
  };

  A.empty = function(icon, title, text) {
    return '<div class="adm-empty"><span><i data-lucide="' + icon + '"></i></span><h4>' + A.esc(title) + '</h4><p>' + A.esc(text || '') + '</p></div>';
  };

  A.errorBox = function(msg, retryId) {
    return '<div class="adm-empty err"><span><i data-lucide="alert-triangle"></i></span><h4>تعذر التحميل</h4><p>' + A.esc(msg || '') + '</p>' +
      (retryId ? '<button class="adm-btn primary" id="' + retryId + '"><i data-lucide="refresh-cw"></i> إعادة المحاولة</button>' : '') + '</div>';
  };

  A.planChip = function(plan, billing) {
    return '<span class="adm-chip plan-' + plan + '">' + A.planLabel(plan) + (billing ? ' · ' + A.billingLabel(billing) : '') + '</span>';
  };

  A.pointsCell = function(u) {
    if (u.plan === 'business') return '<span class="adm-pts unlimited"><i data-lucide="infinity"></i> بدون نقاط</span>';
    var max = u.max_gold || 0;
    var pct = max > 0 ? Math.min(100, Math.round(u.gold / max * 100)) : 0;
    return '<div class="adm-pts"><b dir="ltr">' + A.num(u.gold) + ' / ' + A.num(max) + '</b><div class="adm-pts-bar"><div style="width:' + pct + '%"></div></div>' +
      (u.has_points_override ? '<small>حد مخصص</small>' : '') + '</div>';
  };
})();