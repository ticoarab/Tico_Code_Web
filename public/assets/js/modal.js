/**
 * public/assets/js/modal.js
 * نظام نوافذ منبثقة موحد لكل صفحات تيكو كود
 * - بديل عن alert/confirm/prompt
 * - API قائم على Promise
 * - يدعم focus trap و ESC و RTL والوضع الداكن
 *
 * الاستخدام:
 *   await TicoModal.alert('تم الحفظ');
 *   await TicoModal.alert('خطأ في الاتصال', { type: 'error', title: 'خطأ' });
 *   const ok = await TicoModal.confirm('هل تريد الحذف؟', { type: 'danger', okText: 'نعم', cancelText: 'إلغاء' });
 *   const val = await TicoModal.prompt('اكتب اسمك', { type: 'info', defaultValue: 'أحمد' });
 *   TicoModal.show({ title: 'عنوان', body: '<p>HTML</p>', buttons: [...] });
 */
(function () {
  'use strict';

  var OVERLAY_ID = 'tico-modal-overlay';
  var STYLE_ID = 'tico-modal-styles';

  var ICONS = {
    info:    '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
    success: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    warning: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    error:   '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    danger:  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    question:'<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    close:   '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
  };

  var CSS = [
    '#tico-modal-overlay{',
    '  position:fixed;inset:0;z-index:999998;',
    '  display:flex;align-items:center;justify-content:center;',
    '  padding:20px;background:rgba(10,22,40,0.58);',
    '  backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);',
    '  opacity:0;transition:opacity 0.22s ease;',
    '  overflow-y:auto;direction:rtl;',
    '}',
    '#tico-modal-overlay.tico-modal-open{opacity:1}',
    '.tico-modal{',
    '  background:#ffffff;color:#0a1a2b;',
    '  border:1px solid #d4e2ee;border-radius:22px;',
    '  width:100%;max-width:480px;',
    '  box-shadow:0 32px 80px rgba(11,59,92,0.30),0 4px 14px rgba(11,59,92,0.10);',
    '  font-family:"Tajawal",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;',
    '  direction:rtl;text-align:right;',
    '  transform:translateY(14px) scale(0.97);opacity:0;',
    '  transition:transform 0.28s cubic-bezier(0.22,1,0.36,1),opacity 0.22s ease;',
    '  max-height:calc(100dvh - 40px);display:flex;flex-direction:column;overflow:hidden;',
    '}',
    '#tico-modal-overlay.tico-modal-open .tico-modal{transform:translateY(0) scale(1);opacity:1}',
    '.tico-modal-sm{max-width:380px}',
    '.tico-modal-lg{max-width:720px}',
    '.tico-modal-header{',
    '  display:flex;align-items:center;gap:12px;',
    '  padding:20px 22px 0;flex-shrink:0;',
    '}',
    '.tico-modal-icon{',
    '  flex-shrink:0;width:52px;height:52px;border-radius:14px;',
    '  display:inline-flex;align-items:center;justify-content:center;',
    '}',
    '.tico-modal-icon svg{display:block}',
    '.tico-modal-icon.info{background:rgba(0,168,204,0.14);color:#0082a0}',
    '.tico-modal-icon.success{background:rgba(30,215,96,0.14);color:#17b854}',
    '.tico-modal-icon.warning{background:rgba(255,183,3,0.18);color:#d69400}',
    '.tico-modal-icon.error{background:rgba(231,76,60,0.14);color:#e74c3c}',
    '.tico-modal-icon.danger{background:rgba(231,76,60,0.14);color:#e74c3c}',
    '.tico-modal-icon.question{background:rgba(139,92,246,0.14);color:#7c3aed}',
    '.tico-modal-title-wrap{flex:1;min-width:0}',
    '.tico-modal-title{font-weight:800;font-size:1.1rem;line-height:1.35;color:#0a1a2b;margin:0}',
    '.tico-modal-close{',
    '  flex-shrink:0;background:transparent;border:none;color:#4a6076;',
    '  padding:6px;border-radius:8px;cursor:pointer;',
    '  display:inline-flex;align-items:center;justify-content:center;',
    '  transition:background 0.15s,color 0.15s;',
    '  margin:-6px -6px -6px 0;',
    '}',
    '.tico-modal-close:hover{background:rgba(231,76,60,0.10);color:#e74c3c}',
    '.tico-modal-body{',
    '  padding:16px 22px 22px;',
    '  font-size:0.95rem;line-height:1.75;color:#0a1a2b;',
    '  overflow-y:auto;flex:1;word-break:break-word;',
    '}',
    '.tico-modal-body.no-icon{padding-top:22px}',
    '.tico-modal-body p{margin:0 0 10px}',
    '.tico-modal-body p:last-child{margin-bottom:0}',
    '.tico-modal-body strong{color:#0b3b5c;font-weight:800}',
    '.tico-modal-input{',
    '  width:100%;margin-top:12px;padding:11px 14px;',
    '  border:1.5px solid #d4e2ee;border-radius:11px;',
    '  font-family:inherit;font-size:16px;background:#f5f9fe;color:#0a1a2b;',
    '  outline:none;transition:border-color 0.15s,box-shadow 0.15s;',
    '}',
    '.tico-modal-input:focus{border-color:#00a8cc;box-shadow:0 0 0 4px rgba(0,168,204,0.15)}',
    '.tico-modal-actions{',
    '  display:flex;gap:10px;flex-wrap:wrap;',
    '  padding:14px 22px 20px;',
    '  border-top:1px solid #d4e2ee;background:#f5f9fe;',
    '  flex-shrink:0;',
    '}',
    '.tico-modal-btn{',
    '  flex:1;min-width:100px;',
    '  padding:12px 20px;border-radius:12px;border:1.5px solid transparent;',
    '  font-family:inherit;font-weight:800;font-size:0.92rem;',
    '  cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;',
    '  transition:transform 0.12s,box-shadow 0.15s,background 0.15s,color 0.15s,border-color 0.15s;',
    '}',
    '.tico-modal-btn:active{transform:scale(0.98)}',
    '.tico-modal-btn.primary{background:linear-gradient(135deg,#0b3b5c,#00a8cc);color:#fff;box-shadow:0 6px 16px rgba(11,59,92,0.22)}',
    '.tico-modal-btn.primary:hover{box-shadow:0 10px 24px rgba(11,59,92,0.28)}',
    '.tico-modal-btn.accent{background:linear-gradient(135deg,#1ed760,#17b854);color:#fff;box-shadow:0 6px 16px rgba(30,215,96,0.28)}',
    '.tico-modal-btn.accent:hover{box-shadow:0 10px 24px rgba(30,215,96,0.38)}',
    '.tico-modal-btn.danger{background:linear-gradient(135deg,#e74c3c,#c0392b);color:#fff;box-shadow:0 6px 16px rgba(231,76,60,0.24)}',
    '.tico-modal-btn.danger:hover{box-shadow:0 10px 24px rgba(231,76,60,0.34)}',
    '.tico-modal-btn.ghost{background:#ffffff;color:#0a1a2b;border-color:#d4e2ee}',
    '.tico-modal-btn.ghost:hover{border-color:#00a8cc;color:#0082a0}',
    'html[data-theme="dark"] .tico-modal{background:#142237;color:#eaf2fb;border-color:#22374f}',
    'html[data-theme="dark"] .tico-modal-title{color:#eaf2fb}',
    'html[data-theme="dark"] .tico-modal-close{color:#9ab0c8}',
    'html[data-theme="dark"] .tico-modal-close:hover{background:rgba(231,76,60,0.18);color:#ff8a7a}',
    'html[data-theme="dark"] .tico-modal-body{color:#eaf2fb}',
    'html[data-theme="dark"] .tico-modal-body strong{color:#7cc4f0}',
    'html[data-theme="dark"] .tico-modal-input{background:#1a2c45;border-color:#22374f;color:#eaf2fb}',
    'html[data-theme="dark"] .tico-modal-input:focus{border-color:#4dd4f0;box-shadow:0 0 0 4px rgba(77,212,240,0.15)}',
    'html[data-theme="dark"] .tico-modal-actions{background:#1a2c45;border-color:#22374f}',
    'html[data-theme="dark"] .tico-modal-btn.ghost{background:#142237;color:#eaf2fb;border-color:#22374f}',
    'html[data-theme="dark"] .tico-modal-btn.ghost:hover{border-color:#4dd4f0;color:#4dd4f0}',
    'html[data-theme="dark"] .tico-modal-icon.info{color:#4dd4f0}',
    'html[data-theme="dark"] .tico-modal-icon.success{color:#1ed760}',
    'html[data-theme="dark"] .tico-modal-icon.warning{color:#ffb703}',
    'html[data-theme="dark"] .tico-modal-icon.error,html[data-theme="dark"] .tico-modal-icon.danger{color:#ff8a7a}',
    'html[data-theme="dark"] .tico-modal-icon.question{color:#a78bfa}',
    '@media (max-width:560px){',
    '  #tico-modal-overlay{padding:14px}',
    '  .tico-modal{border-radius:18px}',
    '  .tico-modal-actions{flex-direction:column}',
    '  .tico-modal-btn{width:100%;flex:none}',
    '  .tico-modal-header{padding:16px 18px 0}',
    '  .tico-modal-body{padding:14px 18px 18px}',
    '  .tico-modal-actions{padding:12px 18px 16px}',
    '}',
    '@media (prefers-reduced-motion:reduce){',
    '  #tico-modal-overlay,.tico-modal{transition:none}',
    '}',
    'body.tico-modal-no-scroll{overflow:hidden}'
  ].join('\n');

  var activeOverlay = null;
  var activeResolve = null;
  var lastFocusedElement = null;
  var keyHandler = null;

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    var d = document.createElement('div');
    d.textContent = String(str);
    return d.innerHTML;
  }

  function safeBodyHtml(body) {
    // إذا كان يحتوي على وسوم HTML نعتبره HTML — وإلا نعتبره نصاً ونهرّبه
    if (typeof body !== 'string') return '';
    if (/<[a-z][\s\S]*>/i.test(body)) return body;
    return escapeHtml(body).replace(/\n/g, '<br>');
  }

  function cleanup(result) {
    if (!activeOverlay) return;
    var overlay = activeOverlay;
    var resolve = activeResolve;

    activeOverlay = null;
    activeResolve = null;

    if (keyHandler) {
      document.removeEventListener('keydown', keyHandler, true);
      keyHandler = null;
    }

    overlay.classList.remove('tico-modal-open');
    document.body.classList.remove('tico-modal-no-scroll');

    setTimeout(function () {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        try { lastFocusedElement.focus({ preventScroll: true }); } catch (e) {}
      }
      lastFocusedElement = null;
    }, 220);

    if (resolve) resolve(result);
  }

  function buildOverlay(options, resolve) {
    injectStyles();

    // امنع وجود نافذة سابقة
    if (activeOverlay) {
      cleanup(null);
    }

    lastFocusedElement = document.activeElement;
    activeResolve = resolve;

    var overlay = document.createElement('div');
    overlay.id = OVERLAY_ID;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    if (options.title) overlay.setAttribute('aria-label', options.title);

    var type = options.type || 'info';
    var iconHtml = options.hideIcon ? '' : '<div class="tico-modal-icon ' + type + '">' + (ICONS[type] || ICONS.info) + '</div>';

    var titleHtml = options.title
      ? '<div class="tico-modal-title-wrap"><h2 class="tico-modal-title">' + escapeHtml(options.title) + '</h2></div>'
      : '<div class="tico-modal-title-wrap"></div>';

    var closeHtml = options.hideClose
      ? ''
      : '<button type="button" class="tico-modal-close" aria-label="إغلاق">' + ICONS.close + '</button>';

    var sizeClass = '';
    if (options.size === 'sm') sizeClass = ' tico-modal-sm';
    else if (options.size === 'lg') sizeClass = ' tico-modal-lg';

    var bodyHtml = '';
    var inputHtml = '';
    if (options.mode === 'prompt') {
      inputHtml =
        '<input type="' + (options.inputType || 'text') + '" class="tico-modal-input" ' +
        'value="' + escapeHtml(options.defaultValue || '') + '" ' +
        'placeholder="' + escapeHtml(options.placeholder || '') + '" />';
      bodyHtml = '<div class="tico-modal-body' + (iconHtml ? '' : ' no-icon') + '">' + safeBodyHtml(options.body) + inputHtml + '</div>';
    } else {
      bodyHtml = '<div class="tico-modal-body' + (iconHtml ? '' : ' no-icon') + '">' + safeBodyHtml(options.body) + '</div>';
    }

    var buttonsHtml = '';
    if (options.buttons && options.buttons.length) {
      buttonsHtml = '<div class="tico-modal-actions">';
      for (var i = 0; i < options.buttons.length; i++) {
        var b = options.buttons[i];
        buttonsHtml +=
          '<button type="button" class="tico-modal-btn ' + (b.variant || 'ghost') + '" ' +
          'data-tico-btn="' + escapeHtml(b.value !== undefined ? String(b.value) : String(i)) + '">' +
          escapeHtml(b.label || 'موافق') +
          '</button>';
      }
      buttonsHtml += '</div>';
    }

    overlay.innerHTML =
      '<div class="tico-modal' + sizeClass + '">' +
        '<div class="tico-modal-header">' +
          iconHtml + titleHtml + closeHtml +
        '</div>' +
        bodyHtml +
        buttonsHtml +
      '</div>';

    document.body.appendChild(overlay);
    document.body.classList.add('tico-modal-no-scroll');

    activeOverlay = overlay;

    requestAnimationFrame(function () {
      overlay.classList.add('tico-modal-open');
    });

    // التفاعلات
    var closeBtn = overlay.querySelector('.tico-modal-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', function () {
        cleanup(options.mode === 'prompt' ? null : null);
      });
    }

    // أزرار
    overlay.querySelectorAll('[data-tico-btn]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var rawVal = this.getAttribute('data-tico-btn');
        var resultValue = rawVal;
        // حاول تحويله إلى boolean/رقم
        if (rawVal === 'true') resultValue = true;
        else if (rawVal === 'false') resultValue = false;
        else if (/^-?\d+$/.test(rawVal)) resultValue = parseInt(rawVal, 10);

        if (options.mode === 'prompt') {
          var input = overlay.querySelector('.tico-modal-input');
          if (rawVal === 'ok') {
            cleanup(input ? input.value : null);
          } else {
            cleanup(null);
          }
        } else {
          cleanup(resultValue);
        }
      });
    });

    // ESC + Enter
    keyHandler = function (e) {
      if (!activeOverlay) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        if (options.mode === 'prompt') cleanup(null);
        else if (!options.hideClose) {
          var cancelBtn = overlay.querySelector('[data-tico-btn="cancel"]');
          if (cancelBtn) cancelBtn.click();
          else cleanup(null);
        }
        return;
      }

      if (e.key === 'Enter' && options.mode === 'prompt') {
        var input = overlay.querySelector('.tico-modal-input');
        if (input && document.activeElement === input) {
          e.preventDefault();
          var okBtn = overlay.querySelector('[data-tico-btn="ok"]');
          if (okBtn) okBtn.click();
          else cleanup(input.value);
        }
      }

      // Focus trap
      if (e.key === 'Tab') {
        var focusables = overlay.querySelectorAll(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        var first = focusables[0];
        var last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', keyHandler, true);

    // تركيز أول عنصر
    setTimeout(function () {
      var toFocus = overlay.querySelector('.tico-modal-input')
        || overlay.querySelector('.tico-modal-btn')
        || overlay.querySelector('.tico-modal-close');
      if (toFocus) {
        try { toFocus.focus({ preventScroll: true }); } catch (e) {}
      }
    }, 80);

    return overlay;
  }

  /* ============================================================
     API
     ============================================================ */

  function alert(message, options) {
    options = options || {};
    var type = options.type || 'info';
    return new Promise(function (resolve) {
      buildOverlay({
        mode: 'alert',
        type: type,
        title: options.title || '',
        body: message,
        hideClose: true,
        buttons: [
          { label: options.okText || 'حسناً', variant: 'primary', value: true }
        ]
      }, resolve);
    });
  }

  function confirm(message, options) {
    options = options || {};
    var type = options.type || 'question';
    return new Promise(function (resolve) {
      buildOverlay({
        mode: 'confirm',
        type: type,
        title: options.title || 'تأكيد',
        body: message,
        hideClose: true,
        buttons: [
          { label: options.cancelText || 'إلغاء', variant: 'ghost', value: false },
          { label: options.okText || 'تأكيد', variant: (type === 'danger' || type === 'error') ? 'danger' : 'primary', value: true }
        ]
      }, function (result) {
        resolve(result === true);
      });
    });
  }

  function prompt(message, options) {
    options = options || {};
    var type = options.type || 'question';
    return new Promise(function (resolve) {
      buildOverlay({
        mode: 'prompt',
        type: type,
        title: options.title || 'إدخال',
        body: message,
        defaultValue: options.defaultValue || '',
        placeholder: options.placeholder || '',
        inputType: options.inputType || 'text',
        hideClose: true,
        buttons: [
          { label: options.cancelText || 'إلغاء', variant: 'ghost', value: 'cancel' },
          { label: options.okText || 'حسناً', variant: 'primary', value: 'ok' }
        ]
      }, resolve);
    });
  }

  function show(options) {
    options = options || {};
    return new Promise(function (resolve) {
      buildOverlay({
        mode: 'custom',
        type: options.type || 'info',
        title: options.title || '',
        body: options.body || '',
        buttons: options.buttons || [{ label: 'إغلاق', variant: 'ghost', value: null }],
        hideClose: options.hideClose !== false,
        size: options.size || '',
        hideIcon: options.hideIcon === true
      }, resolve);
    });
  }

  function close() {
    if (activeOverlay) cleanup(null);
  }

  window.TicoModal = {
    alert: alert,
    confirm: confirm,
    prompt: prompt,
    show: show,
    close: close,
    isOpen: function () { return activeOverlay !== null; }
  };
})();