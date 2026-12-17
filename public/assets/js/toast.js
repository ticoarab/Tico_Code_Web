/**
 * public/assets/js/toast.js
 * نظام إشعارات موحد لكل صفحات تيكو كود
 * - بديل عن alert()
 * - يدعم: success, error, warning, info, loading
 * - طابور — لا يتراكم أكثر من 5 في نفس الوقت
 * - إغلاق تلقائي + إغلاق يدوي بـ X
 * - يدعم RTL والوضع الداكن
 *
 * الاستخدام:
 *   TicoToast.success('تم الحفظ');
 *   TicoToast.error('فشل الاتصال', { duration: 6000 });
 *   TicoToast.info('معلومة');
 *   TicoToast.warning('تنبيه');
 *   const id = TicoToast.show('loading...', 'loading', { duration: 0 });
 *   TicoToast.dismiss(id);
 *   TicoToast.clearAll();
 */
(function () {
  'use strict';

  var CONTAINER_ID = 'tico-toast-container';
  var MAX_TOASTS = 5;
  var DEFAULT_DURATION = {
    success: 3500,
    error:   7000,
    warning: 5500,
    info:    4500,
    loading: 0
  };

  var ICONS = {
    success: '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    error:   '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    warning: '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info:    '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    loading: '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" class="tico-toast-spin"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg>',
    close:   '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
  };

  var STYLE_ID = 'tico-toast-styles';
  var CSS = [
    '#tico-toast-container{',
    '  position:fixed;top:20px;left:50%;transform:translateX(-50%);',
    '  z-index:999999;display:flex;flex-direction:column;gap:10px;',
    '  align-items:center;pointer-events:none;',
    '  max-width:calc(100vw - 32px);width:max-content;',
    '  direction:rtl;',
    '}',
    '@media (max-width:560px){#tico-toast-container{top:12px;max-width:calc(100vw - 20px)}}',
    '.tico-toast{',
    '  pointer-events:auto;display:flex;align-items:flex-start;gap:12px;',
    '  background:#ffffff;color:#0a1a2b;',
    '  border:1px solid #d4e2ee;border-radius:14px;',
    '  padding:12px 14px;min-width:260px;max-width:min(520px,calc(100vw - 32px));',
    '  box-shadow:0 12px 32px rgba(11,59,92,0.18),0 2px 6px rgba(11,59,92,0.08);',
    '  font-family:"Tajawal",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;',
    '  font-size:0.9rem;font-weight:700;line-height:1.6;',
    '  position:relative;overflow:hidden;',
    '  transform:translateY(-14px) scale(0.96);opacity:0;',
    '  transition:transform 0.28s cubic-bezier(0.22,1,0.36,1),opacity 0.22s ease;',
    '}',
    '.tico-toast.tico-toast-show{transform:translateY(0) scale(1);opacity:1}',
    '.tico-toast.tico-toast-hide{transform:translateY(-14px) scale(0.96);opacity:0}',
    '.tico-toast-icon{',
    '  flex-shrink:0;width:34px;height:34px;border-radius:10px;',
    '  display:inline-flex;align-items:center;justify-content:center;',
    '  margin-top:1px;',
    '}',
    '.tico-toast-icon svg{display:block}',
    '.tico-toast-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
    '.tico-toast-title{font-weight:800;font-size:0.92rem;line-height:1.35;display:none}',
    '.tico-toast.has-title .tico-toast-title{display:block}',
    '.tico-toast-message{font-weight:600;font-size:0.86rem;line-height:1.65;word-break:break-word}',
    '.tico-toast-close{',
    '  flex-shrink:0;background:transparent;border:none;color:inherit;',
    '  opacity:0.55;cursor:pointer;padding:6px;border-radius:8px;',
    '  display:inline-flex;align-items:center;justify-content:center;',
    '  transition:opacity 0.15s,background 0.15s,color 0.15s;',
    '  margin:-4px -4px -4px 0;',
    '}',
    '.tico-toast-close:hover{opacity:1;background:rgba(0,0,0,0.06)}',
    '.tico-toast-progress{',
    '  position:absolute;bottom:0;left:0;height:3px;',
    '  border-radius:0 0 0 14px;opacity:0.55;',
    '  transform-origin:right center;',
    '  animation:tico-toast-progress-shrink linear forwards;',
    '}',
    '@keyframes tico-toast-progress-shrink{from{transform:scaleX(1)}to{transform:scaleX(0)}}',
    '.tico-toast-spin{animation:tico-toast-spin 1s linear infinite;transform-origin:center}',
    '@keyframes tico-toast-spin{to{transform:rotate(360deg)}}',
    '.tico-toast.success{border-color:rgba(30,215,96,0.42)}',
    '.tico-toast.success .tico-toast-icon{background:rgba(30,215,96,0.14);color:#17b854}',
    '.tico-toast.success .tico-toast-progress{background:#1ed760}',
    '.tico-toast.error{border-color:rgba(231,76,60,0.42)}',
    '.tico-toast.error .tico-toast-icon{background:rgba(231,76,60,0.14);color:#e74c3c}',
    '.tico-toast.error .tico-toast-progress{background:#e74c3c}',
    '.tico-toast.warning{border-color:rgba(255,183,3,0.45)}',
    '.tico-toast.warning .tico-toast-icon{background:rgba(255,183,3,0.18);color:#d69400}',
    '.tico-toast.warning .tico-toast-progress{background:#ffb703}',
    '.tico-toast.info{border-color:rgba(0,168,204,0.42)}',
    '.tico-toast.info .tico-toast-icon{background:rgba(0,168,204,0.14);color:#0082a0}',
    '.tico-toast.info .tico-toast-progress{background:#00a8cc}',
    '.tico-toast.loading{border-color:rgba(0,168,204,0.42)}',
    '.tico-toast.loading .tico-toast-icon{background:rgba(0,168,204,0.14);color:#00a8cc}',
    '.tico-toast.loading .tico-toast-close{display:none}',
    'html[data-theme="dark"] .tico-toast{',
    '  background:#142237;color:#eaf2fb;border-color:#22374f;',
    '  box-shadow:0 12px 32px rgba(0,0,0,0.55),0 2px 6px rgba(0,0,0,0.35);',
    '}',
    'html[data-theme="dark"] .tico-toast-close:hover{background:rgba(255,255,255,0.08)}',
    'html[data-theme="dark"] .tico-toast.success .tico-toast-icon{color:#1ed760}',
    'html[data-theme="dark"] .tico-toast.error .tico-toast-icon{color:#ff8a7a}',
    'html[data-theme="dark"] .tico-toast.warning .tico-toast-icon{color:#ffb703}',
    'html[data-theme="dark"] .tico-toast.info .tico-toast-icon{color:#4dd4f0}',
    'html[data-theme="dark"] .tico-toast.loading .tico-toast-icon{color:#4dd4f0}',
    '@media (prefers-reduced-motion:reduce){',
    '  .tico-toast,.tico-toast.tico-toast-show,.tico-toast.tico-toast-hide{transition:none}',
    '  .tico-toast-progress{animation:none}',
    '  .tico-toast-spin{animation:none}',
    '}'
  ].join('\n');

  var activeToasts = [];
  var idCounter = 0;

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  function ensureContainer() {
    var c = document.getElementById(CONTAINER_ID);
    if (c) return c;
    c = document.createElement('div');
    c.id = CONTAINER_ID;
    c.setAttribute('role', 'region');
    c.setAttribute('aria-live', 'polite');
    c.setAttribute('aria-label', 'إشعارات');
    document.body.appendChild(c);
    return c;
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    var div = document.createElement('div');
    div.textContent = String(str);
    return div.innerHTML;
  }

  function removeToast(id) {
    for (var i = 0; i < activeToasts.length; i++) {
      if (activeToasts[i].id === id) {
        var entry = activeToasts[i];
        activeToasts.splice(i, 1);
        if (entry.timer) clearTimeout(entry.timer);
        var el = entry.el;
        if (el && el.parentNode) {
          el.classList.remove('tico-toast-show');
          el.classList.add('tico-toast-hide');
          setTimeout(function () {
            if (el.parentNode) el.parentNode.removeChild(el);
          }, 300);
        }
        return true;
      }
    }
    return false;
  }

  function clearAll() {
    var copy = activeToasts.slice();
    for (var i = 0; i < copy.length; i++) {
      removeToast(copy[i].id);
    }
  }

  function enforceMaxToasts() {
    while (activeToasts.length >= MAX_TOASTS) {
      var oldest = activeToasts[0];
      if (!oldest) break;
      removeToast(oldest.id);
    }
  }

  function show(message, type, options) {
    injectStyles();

    type = type || 'info';
    if (!ICONS[type]) type = 'info';

    options = options || {};
    var title = options.title || '';
    var duration = options.duration;
    if (typeof duration !== 'number') {
      duration = DEFAULT_DURATION[type];
    }

    // loading = لا إغلاق تلقائي افتراضياً
    if (type === 'loading' && duration === undefined) {
      duration = 0;
    }

    var id = 'tico-toast-' + (++idCounter);
    var container = ensureContainer();
    enforceMaxToasts();

    var el = document.createElement('div');
    el.className = 'tico-toast ' + type + (title ? ' has-title' : '');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    el.dataset.toastId = id;

    el.innerHTML =
      '<div class="tico-toast-icon">' + ICONS[type] + '</div>' +
      '<div class="tico-toast-body">' +
        (title ? '<div class="tico-toast-title">' + escapeHtml(title) + '</div>' : '') +
        '<div class="tico-toast-message">' + escapeHtml(message) + '</div>' +
      '</div>' +
      '<button type="button" class="tico-toast-close" aria-label="إغلاق">' + ICONS.close + '</button>' +
      (duration > 0
        ? '<div class="tico-toast-progress" style="animation-duration:' + duration + 'ms"></div>'
        : '');

    var closeBtn = el.querySelector('.tico-toast-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () { removeToast(id); });
    }

    container.appendChild(el);

    // force reflow then show
    void el.offsetWidth;
    el.classList.add('tico-toast-show');

    var entry = { id: id, el: el, timer: null };
    activeToasts.push(entry);

    if (duration > 0) {
      entry.timer = setTimeout(function () { removeToast(id); }, duration);
    }

    return id;
  }

  function success(message, options) {
    return show(message, 'success', options);
  }
  function error(message, options) {
    return show(message, 'error', options);
  }
  function warning(message, options) {
    return show(message, 'warning', options);
  }
  function info(message, options) {
    return show(message, 'info', options);
  }
  function loading(message, options) {
    return show(message, 'loading', options || { duration: 0 });
  }

  function dismiss(id) {
    return removeToast(id);
  }

  window.TicoToast = {
    show: show,
    success: success,
    error: error,
    warning: warning,
    info: info,
    loading: loading,
    dismiss: dismiss,
    clearAll: clearAll
  };
})();