/**
 * 07-preview.js — Preview, Device Sizes, Console, Fullscreen, New Tab
 */
(function(){
  'use strict';

  TicoEditor.preview = {
    init: function(){
      var refreshBtn = document.getElementById('refreshPreviewBtn');
      var fullscreenBtn = document.getElementById('fullscreenPreviewBtn');
      var newTabBtn = document.getElementById('openInNewTabBtn');
      var fullscreenEditorBtn = document.getElementById('fullscreenEditorBtn');

      if (refreshBtn) refreshBtn.addEventListener('click', function(){
        TicoEditor.preview.reloadFully();
        TicoEditor.toast('تم تحديث المعاينة', 'success', 1600);
      });
      if (fullscreenBtn) fullscreenBtn.addEventListener('click', TicoEditor.preview.togglePreviewFullscreen);
      if (newTabBtn) newTabBtn.addEventListener('click', TicoEditor.preview.openInNewTab);
      if (fullscreenEditorBtn) fullscreenEditorBtn.addEventListener('click', TicoEditor.preview.toggleEditorFullscreen);
      TicoEditor.preview.console.init();

      // العزل الأمني: كود المستخدم يعمل في iframe بدون allow-same-origin
      var pf = document.getElementById('previewFrame');
      if (pf) pf.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads');

      // Device buttons
      var deviceToolbar = document.getElementById('deviceToolbar');
      if (deviceToolbar) {
        deviceToolbar.querySelectorAll('.device-btn').forEach(function(btn){
          btn.addEventListener('click', function(){
            var device = this.dataset.device;
            if (device === 'custom') { TicoEditor.preview.openDeviceCustomModal(); return; }
            TicoEditor.state.currentDevice = device;
            TicoEditor.preview.applyDeviceSize();
            if (device === 'desktop') TicoEditor.toast('وضع سطح المكتب', 'success', 1200);
            else if (device === 'mobile') TicoEditor.toast('وضع الهاتف (375×667)', 'success', 1200);
            else if (device === 'tablet') TicoEditor.toast('وضع اللوحي (768×1024)', 'success', 1200);
          });
        });
      }

      // Custom device modal
      var customClose = document.getElementById('deviceCustomClose');
      var customApply = document.getElementById('deviceCustomApplyBtn');
      var customW = document.getElementById('deviceCustomWidthInput');
      var customH = document.getElementById('deviceCustomHeightInput');
      if (customClose) customClose.addEventListener('click', TicoEditor.preview.closeDeviceCustomModal);
      if (customApply) customApply.addEventListener('click', TicoEditor.preview.applyDeviceCustomSize);
      if (customW) customW.addEventListener('keydown', function(e){ if (e.key === 'Enter') TicoEditor.preview.applyDeviceCustomSize(); });
      if (customH) customH.addEventListener('keydown', function(e){ if (e.key === 'Enter') TicoEditor.preview.applyDeviceCustomSize(); });

      // Preset buttons
      document.querySelectorAll('#devicePresets .device-preset-btn').forEach(function(btn){
        btn.addEventListener('click', function(){
          if (customW) customW.value = this.dataset.w;
          if (customH) customH.value = this.dataset.h;
          customW && customW.classList.remove('invalid');
          customH && customH.classList.remove('invalid');
        });
      });

      // Listen for postMessage from iframe (console)
      window.addEventListener('message', function(event){
        var frame = document.getElementById('previewFrame');
        if (!frame || event.source !== frame.contentWindow) return;
        var data = event.data;
        if (data && data.__ticoConsole === true && Array.isArray(data.args)) {
          var allowed = ['log', 'info', 'warn', 'error', 'debug'];
          var type = allowed.indexOf(data.type) !== -1 ? data.type : 'log';
          TicoEditor.preview.addConsoleMessage(type, data.args.slice(0, 20));
        }
      });

      // Bottom nav (mobile) — tab switching
      var bottomNav = document.getElementById('bottomNavEditor');
      if (bottomNav) {
        bottomNav.querySelectorAll('.nav-item').forEach(function(item){
          item.addEventListener('click', function(e){
            e.preventDefault(); e.stopPropagation();
            var tab = this.dataset.tab;
            TicoEditor.editor.blur();
            bottomNav.querySelectorAll('.nav-item').forEach(function(n){ n.classList.remove('active'); });
            this.classList.add('active');

            var main = document.getElementById('editorMain');
            if (tab === 'preview') {
              if (window.innerWidth <= 900) {
                main.classList.add('preview-mode');
                TicoEditor.state.currentDevice = 'desktop';
                var wrap = document.getElementById('previewFrameWrapper');
                wrap.classList.remove('device-mode');
                wrap.classList.add('desktop-mode');
                var frame = document.getElementById('previewFrame');
                frame.removeAttribute('style');
                frame.style.width = '100%';
                frame.style.height = '100%';
              }
              TicoEditor.preview.updatePreview();
            } else {
              if (window.innerWidth <= 900) main.classList.remove('preview-mode');
              var targetFile = tab === 'html' ? 'index.html' : (tab === 'css' ? 'style.css' : 'script.js');
              if (TicoEditor.state.files[targetFile] !== undefined) {
                TicoEditor.editor.openFile(targetFile, false, true);
              } else if (targetFile) {
                TicoEditor.toast('الملف ' + targetFile + ' غير موجود', 'info');
              }
            }
            // Update toolbar visibility
            var toolbar = document.getElementById('editorToolbar');
            if (toolbar) {
              if (window.innerWidth <= 900 && main.classList.contains('preview-mode')) toolbar.classList.add('mobile-hidden');
              else toolbar.classList.remove('mobile-hidden');
            }
          });
        });
      }

      // Resize / orientation
      window.addEventListener('resize', TicoEditor.preview.handleResize, { passive: true });
      window.addEventListener('orientationchange', function(){ setTimeout(TicoEditor.preview.handleResize, 200); }, { passive: true });

      // Resizer (desktop)
      TicoEditor.preview.initResizer();
    },

    /* ===================== PREVIEW HTML BUILDER ===================== */
    buildHTML: function(includeConsole){
      var html = TicoEditor.state.files['index.html'] || '';
      var css = TicoEditor.state.files['style.css'] || '';
      var js = TicoEditor.state.files['script.js'] || '';

      // بديل localStorage/sessionStorage داخل iframe المعزول (بدون allow-same-origin)
      var storageShim = '\n<script>\n(function(){\n' +
        '  function make(){ var d = {}; return {\n' +
        '    getItem: function(k){ return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; },\n' +
        '    setItem: function(k, v){ d[k] = String(v); },\n' +
        '    removeItem: function(k){ delete d[k]; },\n' +
        '    clear: function(){ d = {}; },\n' +
        '    key: function(i){ return Object.keys(d)[i] || null; },\n' +
        '    get length(){ return Object.keys(d).length; }\n' +
        '  }; }\n' +
        '  ["localStorage", "sessionStorage"].forEach(function(n){\n' +
        '    try { void window[n]; } catch(e) {\n' +
        '      try { Object.defineProperty(window, n, { value: make(), configurable: true }); } catch(e2) {}\n' +
        '    }\n' +
        '  });\n' +
        '})();\n<\/script>';

      var consoleScript = includeConsole ? `
<script>
(function() {
  var origLog = console.log, origInfo = console.info, origWarn = console.warn, origError = console.error, origDebug = console.debug;
  function post(type, args) {
    try {
      window.parent.postMessage({
        __ticoConsole: true, type: type,
        args: Array.prototype.slice.call(args).map(function(a){
          try {
            if (a === null) return 'null';
            if (a === undefined) return 'undefined';
            if (a instanceof Error) return a.stack || a.message || String(a);
            if (typeof a === 'object') return JSON.stringify(a);
            return String(a);
          } catch(e){ return String(a); }
        })
      }, '*');
    } catch(e){}
  }
  console.log = function(){ post('log', arguments); origLog.apply(console, arguments); };
  console.info = function(){ post('info', arguments); origInfo.apply(console, arguments); };
  console.warn = function(){ post('warn', arguments); origWarn.apply(console, arguments); };
  console.error = function(){ post('error', arguments); origError.apply(console, arguments); };
  console.debug = function(){ post('debug', arguments); origDebug.apply(console, arguments); };
  window.addEventListener('error', function(e){ post('error', ['Uncaught Error: ' + (e.message || 'Unknown') + ' (السطر ' + (e.lineno || '?') + ')']); });
  window.addEventListener('unhandledrejection', function(e){ post('error', ['Unhandled Promise: ' + (e.reason ? (e.reason.message || e.reason) : 'Unknown')]); });
})();
<\/script>` : '';

      var headInject = storageShim + consoleScript;
      var styleTag = '<style>\n' + css + '\n</style>';
      var scriptTag = '<script>\n' + js + '\n<\/script>';

      // ملاحظة: نستخدم دوال في replace حتى لا تُفسَّر الرموز $& و $' داخل كود المستخدم
      var full = html;
      if (full.indexOf('</head>') !== -1) {
        full = full.replace('</head>', function(){ return headInject + '\n' + styleTag + '\n</head>'; });
      } else if (/<html[^>]*>/i.test(full)) {
        full = full.replace(/<html([^>]*)>/i, function(_m, attrs){ return '<html' + attrs + '><head>' + headInject + styleTag + '</head>'; });
      } else {
        full = '<!DOCTYPE html>\n<html><head><meta charset="UTF-8">' + headInject + styleTag + '</head><body>' + full + '</body></html>';
      }
      if (full.indexOf('</body>') !== -1) {
        full = full.replace('</body>', function(){ return scriptTag + '\n</body>'; });
      } else {
        full = full + scriptTag;
      }
      return full;
    },

    updatePreview: function(){
      if (TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
      }
      var frame = document.getElementById('previewFrame');
      if (frame) frame.srcdoc = TicoEditor.preview.buildHTML(true);
    },

    reloadFully: function(){
      if (TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
      }
      TicoEditor.preview.clearConsole();
      var frame = document.getElementById('previewFrame');
      if (!frame) return;
      frame.srcdoc = '';
      var html = TicoEditor.preview.buildHTML(true);
      requestAnimationFrame(function(){ frame.srcdoc = html; });
    },

    /* ===================== DEVICE SIZES ===================== */
    applyDeviceSize: function(){
      var wrap = document.getElementById('previewFrameWrapper');
      var frame = document.getElementById('previewFrame');
      var toolbar = document.getElementById('deviceToolbar');
      if (!wrap || !frame) return;

      if (window.innerWidth <= 900) {
        wrap.classList.remove('device-mode');
        wrap.classList.add('desktop-mode');
        frame.removeAttribute('style');
        frame.style.width = '';
        frame.style.height = '';
        if (toolbar) toolbar.querySelectorAll('.device-btn').forEach(b => b.classList.toggle('active', b.dataset.device === 'desktop'));
        return;
      }

      if (toolbar) toolbar.querySelectorAll('.device-btn').forEach(function(b){ b.classList.toggle('active', b.dataset.device === TicoEditor.state.currentDevice); });

      wrap.classList.remove('desktop-mode', 'device-mode');
      frame.removeAttribute('style');

      var d = TicoEditor.state.currentDevice;
      if (d === 'desktop') {
        wrap.classList.add('desktop-mode');
        frame.style.width = '100%';
        frame.style.height = '100%';
      } else if (d === 'mobile') {
        wrap.classList.add('device-mode');
        frame.style.width = '375px';
        frame.style.height = '667px';
      } else if (d === 'tablet') {
        wrap.classList.add('device-mode');
        frame.style.width = '768px';
        frame.style.height = '1024px';
      } else if (d === 'custom') {
        wrap.classList.add('device-mode');
        frame.style.width = TicoEditor.state.customWidth + 'px';
        frame.style.height = TicoEditor.state.customHeight + 'px';
      }
      TicoEditor.refreshIcons();
    },

    openDeviceCustomModal: function(){
      var w = document.getElementById('deviceCustomWidthInput');
      var h = document.getElementById('deviceCustomHeightInput');
      if (w) { w.value = TicoEditor.state.customWidth || ''; w.classList.remove('invalid'); }
      if (h) { h.value = TicoEditor.state.customHeight || ''; h.classList.remove('invalid'); }
      TicoEditor.modal.open('deviceCustomModal');
      setTimeout(function(){ if (w) w.focus(); }, 150);
    },

    closeDeviceCustomModal: function(){ TicoEditor.modal.close('deviceCustomModal'); },

    applyDeviceCustomSize: function(){
      var w = parseInt(document.getElementById('deviceCustomWidthInput').value, 10);
      var h = parseInt(document.getElementById('deviceCustomHeightInput').value, 10);
      var wEl = document.getElementById('deviceCustomWidthInput');
      var hEl = document.getElementById('deviceCustomHeightInput');
      var valid = true;
      if (isNaN(w) || w < 100 || w > 3000) { wEl && wEl.classList.add('invalid'); valid = false; }
      else { wEl && wEl.classList.remove('invalid'); }
      if (isNaN(h) || h < 100 || h > 3000) { hEl && hEl.classList.add('invalid'); valid = false; }
      else { hEl && hEl.classList.remove('invalid'); }
      if (!valid) { TicoEditor.toast('القيم بين 100 و 3000 بكسل', 'error'); return; }
      TicoEditor.state.customWidth = w;
      TicoEditor.state.customHeight = h;
      TicoEditor.state.currentDevice = 'custom';
      TicoEditor.preview.applyDeviceSize();
      TicoEditor.preview.closeDeviceCustomModal();
      TicoEditor.toast('تم تطبيق ' + w + '×' + h, 'success');
    },

    /* ===================== NEW TAB ===================== */
    openInNewTab: function(){
      if (TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
      }
      var inner = TicoEditor.preview.buildHTML(false);
      // صفحة غلاف بسيطة: كود المستخدم يعمل داخل iframe معزول (sandbox) ولا يصل لجلسة المحرر
      var escaped = inner.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      var wrapper = '<!DOCTYPE html><html><head><meta charset="UTF-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>' + TicoEditor.escapeHtml(TicoEditor.state.projectName || 'معاينة') + '</title>' +
        '<style>html,body{margin:0;height:100%;background:#fff}iframe{border:0;width:100%;height:100%;display:block}</style></head><body>' +
        '<iframe sandbox="allow-scripts allow-forms allow-modals allow-popups allow-pointer-lock allow-downloads" srcdoc="' + escaped + '"></iframe>' +
        '</body></html>';
      var blob = new Blob([wrapper], { type: 'text/html;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var win = window.open(url, '_blank');
      if (!win) TicoEditor.toast('تم حجب النافذة. اسمح بالنوافذ المنبثقة.', 'warning', 4000);
      else TicoEditor.toast('تم الفتح في تبويب جديد', 'success');
      setTimeout(function(){ URL.revokeObjectURL(url); }, 120000);
    },

    /* ===================== CONSOLE ===================== */
    toggleConsole: function(){ TicoEditor.preview.console.toggle(); },

    addConsoleMessage: function(type, args){
      var MAX_LINES = 500;
      var text = args.map(function(a){
        if (a === null) return 'null';
        if (a === undefined) return 'undefined';
        if (typeof a === 'object') { try { return JSON.stringify(a); } catch(e){ return String(a); } }
        return String(a);
      }).join(' ');
      if (text.length > 5000) text = text.substring(0, 5000) + '…';
      var now = new Date();
      var msg = { type: type, text: text, time: TicoEditor.formatTime(now), ts: now.getTime() };
      var list = TicoEditor.state.consoleMessages;
      list.push(msg);

      var out = document.getElementById('consoleOutput');
      var count = document.getElementById('consoleCount');
      if (!out) return;

      if (list.length > MAX_LINES) {
        list.shift();
        if (out.firstChild) out.removeChild(out.firstChild);
      }
      var stick = (out.scrollHeight - out.scrollTop - out.clientHeight) < 40;

      var iconMap = { log:'info', info:'info', warn:'alert-triangle', error:'x-circle', debug:'bug' };
      var el = document.createElement('div');
      el.className = 'console-line ' + msg.type;
      el.innerHTML =
        '<span class="console-icon"><i data-lucide="' + (iconMap[msg.type] || 'info') + '"></i></span>' +
        '<span class="console-text">' + TicoEditor.escapeHtml(msg.text) + '</span>' +
        '<span class="console-time">' + msg.time + '</span>' +
        '<button type="button" class="console-line-copy" title="نسخ هذه الرسالة" aria-label="نسخ هذه الرسالة"><i data-lucide="copy"></i></button>';
      el.__msg = msg;
      out.appendChild(el);
      if (stick) out.scrollTop = out.scrollHeight;
      if (count) count.textContent = TicoEditor.formatNumber(list.length);
      TicoEditor.refreshIcons();
    },

    clearConsole: function(){
      TicoEditor.state.consoleMessages = [];
      var out = document.getElementById('consoleOutput');
      var count = document.getElementById('consoleCount');
      if (out) out.innerHTML = '';
      if (count) count.textContent = TicoEditor.convertDigits('0');
    },

    consoleAsText: function(onlyProblems){
      return TicoEditor.state.consoleMessages
        .filter(function(m){ return !onlyProblems || m.type === 'error' || m.type === 'warn'; })
        .map(function(m){ return '[' + m.time + '] ' + m.type.toUpperCase() + ': ' + m.text; })
        .join('\n');
    },

    /* ===================== FULLSCREEN ===================== */
    togglePreviewFullscreen: function(){
      var wrapper = document.getElementById('editorWrapper');
      var main = document.getElementById('editorMain');
      var btn = document.getElementById('fullscreenPreviewBtn');
      var header = document.getElementById('editorHeader');
      var sidebar = document.getElementById('sidebarFiles');
      var toolbar = document.getElementById('editorToolbar');
      var preview = document.getElementById('previewSection');
      var resizer = document.getElementById('editorResizer');
      var bottomNav = document.getElementById('bottomNavEditor');

      var isFs = wrapper.classList.contains('preview-fullscreen-mode');

      if (isFs) {
        // Exit
        wrapper.classList.remove('preview-fullscreen-mode');
        main.classList.remove('preview-fullscreen');
        // على الهاتف نبقى في صفحة المعاينة بعد الخروج من ملء الشاشة
        if (window.innerWidth <= 900) main.classList.add('preview-mode');
        else main.classList.remove('preview-mode');
        if (btn) {
          btn.innerHTML = '<i data-lucide="maximize-2"></i><span>ملء</span>';
          btn.classList.remove('exit-btn');
        }
        if (header) header.style.display = '';
        if (window.innerWidth > 900) {
          sidebar && (sidebar.style.display = '');
          toolbar && (toolbar.style.display = '');
          preview && (preview.style.display = '');
          resizer && (resizer.style.display = '');
        } else {
          sidebar && (sidebar.style.display = 'none');
          toolbar && (toolbar.style.display = '');
          preview && (preview.style.display = '');
          resizer && (resizer.style.display = 'none');
          toolbar && toolbar.classList.add('mobile-hidden');
        }
        if (window.innerWidth <= 900) {
          bottomNav && (bottomNav.style.display = 'flex');
          main.style.paddingBottom = '';
        } else {
          bottomNav && (bottomNav.style.display = 'none');
        }
        main.style.height = '';
        TicoEditor.state.currentDevice = 'desktop';
        var wrap = document.getElementById('previewFrameWrapper');
        var frame = document.getElementById('previewFrame');
        if (wrap) { wrap.classList.remove('device-mode'); wrap.classList.add('desktop-mode'); }
        if (frame) { frame.removeAttribute('style'); frame.style.width = '100%'; frame.style.height = '100%'; }
        // لا نعيد تحميل المعاينة عند الخروج حتى لا تضيع حالة الصفحة
        setTimeout(function(){ TicoEditor.editor.requestMeasure(); }, 100);
      } else {
        // Enter
        wrapper.classList.add('preview-fullscreen-mode');
        main.classList.add('preview-fullscreen');
        if (btn) {
          btn.innerHTML = '<i data-lucide="x"></i><span>خروج</span>';
          btn.classList.add('exit-btn');
        }
        if (header) header.style.display = 'none';
        sidebar && (sidebar.style.display = 'none');
        toolbar && (toolbar.style.display = 'none');
        bottomNav && (bottomNav.style.display = 'none');
        preview && (preview.style.display = '');
        resizer && (resizer.style.display = 'none');
        main.style.paddingBottom = '0';
        main.style.height = '100%';
        setTimeout(function(){
          TicoEditor.preview.updatePreview();
          TicoEditor.preview.applyDeviceSize();
          TicoEditor.editor.requestMeasure();
        }, 100);
      }
      TicoEditor.refreshIcons();
    },

    toggleEditorFullscreen: function(){
      var wrapper = document.getElementById('editorWrapper');
      var btn = document.getElementById('fullscreenEditorBtn');
      var header = document.getElementById('editorHeader');
      var sidebar = document.getElementById('sidebarFiles');
      var toolbar = document.getElementById('editorToolbar');
      var preview = document.getElementById('previewSection');
      var resizer = document.getElementById('editorResizer');
      var bottomNav = document.getElementById('bottomNavEditor');
      var main = document.getElementById('editorMain');

      var isFs = wrapper.classList.contains('editor-fullscreen-mode');

      if (isFs) {
        wrapper.classList.remove('editor-fullscreen-mode');
        if (btn) btn.innerHTML = '<i data-lucide="maximize-2"></i><span>ملء</span>';
        if (header) header.style.display = '';
        sidebar && (sidebar.style.display = '');
        toolbar && (toolbar.style.display = '');
        if (window.innerWidth <= 900) {
          bottomNav && (bottomNav.style.display = 'flex');
          main.style.paddingBottom = '';
        } else {
          bottomNav && (bottomNav.style.display = 'none');
        }
        if (!wrapper.classList.contains('preview-fullscreen-mode')) {
          preview && (preview.style.display = '');
          resizer && (resizer.style.display = '');
        }
      } else {
        wrapper.classList.add('editor-fullscreen-mode');
        if (btn) btn.innerHTML = '<i data-lucide="minimize-2"></i><span>خروج</span>';
        if (header) header.style.display = 'none';
        sidebar && (sidebar.style.display = 'none');
        toolbar && (toolbar.style.display = 'none');
        bottomNav && (bottomNav.style.display = 'none');
        if (window.innerWidth <= 900) main.classList.remove('preview-mode');
        preview && (preview.style.display = 'none');
        resizer && (resizer.style.display = 'none');
        if (window.innerWidth <= 900) main.style.paddingBottom = '0';
      }
      TicoEditor.refreshIcons();
      setTimeout(function(){ TicoEditor.editor.requestMeasure(); }, 100);
    },

    /* ===================== RESIZER ===================== */
    initResizer: function(){
      var resizer = document.getElementById('editorResizer');
      var codeSection = document.getElementById('codeEditorSection');
      var previewSection = document.getElementById('previewSection');
      var wrapper = document.getElementById('editorWrapper');
      if (!resizer || !codeSection || !previewSection || !wrapper) return;
      var drag = null;

      resizer.style.touchAction = 'none';

      function onStart(e){
        if (window.innerWidth <= 900 || e.button > 0) return;
        if (wrapper.classList.contains('editor-fullscreen-mode')) return;
        if (wrapper.classList.contains('preview-fullscreen-mode')) return;
        e.preventDefault();
        var code = codeSection.getBoundingClientRect();
        var prev = previewSection.getBoundingClientRect();
        drag = {
          x: e.clientX,
          width: code.width,
          total: code.width + prev.width,
          // اتجاه السحب يُحسب من موضع اللوحتين فيعمل مع RTL و LTR
          sign: code.left < prev.left ? 1 : -1
        };
        resizer.setPointerCapture(e.pointerId);
        resizer.classList.add('dragging');
        // حتى لا يبتلع إطار المعاينة حركة المؤشر أثناء السحب
        previewSection.style.pointerEvents = 'none';
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';
      }

      function onMove(e){
        if (!drag) return;
        var min = Math.min(200, drag.total / 2);
        var width = drag.width + (e.clientX - drag.x) * drag.sign;
        width = Math.max(min, Math.min(drag.total - min, width));
        var percent = width / drag.total * 100;
        codeSection.style.flex = percent + ' 1 0';
        previewSection.style.flex = (100 - percent) + ' 1 0';
        TicoEditor.editor.requestMeasure();
      }

      function onEnd(){
        if (!drag) return;
        drag = null;
        resizer.classList.remove('dragging');
        previewSection.style.pointerEvents = '';
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        TicoEditor.editor.requestMeasure();
      }

      resizer.addEventListener('pointerdown', onStart);
      resizer.addEventListener('pointermove', onMove);
      resizer.addEventListener('pointerup', onEnd);
      resizer.addEventListener('pointercancel', onEnd);
      resizer.addEventListener('lostpointercapture', onEnd);
      // نقرتان على المقبض تعيدان التقسيم المتساوي
      resizer.addEventListener('dblclick', function(){
        codeSection.style.flex = '';
        previewSection.style.flex = '';
        TicoEditor.editor.requestMeasure();
      });
    },

    /* ===================== RESIZE HANDLER ===================== */
    handleResize: function(){
      var isMobile = window.innerWidth <= 900;
      var wrapper = document.getElementById('editorWrapper');
      var main = document.getElementById('editorMain');
      var header = document.getElementById('editorHeader');
      var sidebar = document.getElementById('sidebarFiles');
      var toolbar = document.getElementById('editorToolbar');
      var preview = document.getElementById('previewSection');
      var resizer = document.getElementById('editorResizer');
      var bottomNav = document.getElementById('bottomNavEditor');
      var codeSection = document.getElementById('codeEditorSection');

      // Device toolbar visible only on desktop
      var devToolbar = document.getElementById('deviceToolbar');
      if (devToolbar) {
        if (isMobile) { devToolbar.style.setProperty('display', 'none', 'important'); }
        else { devToolbar.style.removeProperty('display'); devToolbar.style.display = ''; }
      }

      // Shortcuts list hidden on mobile
      var shortcuts = document.getElementById('shortcutsList');
      if (shortcuts) {
        var section = shortcuts.closest('.settings-section');
        if (isMobile) { shortcuts.style.display = 'none'; if (section) section.style.display = 'none'; }
        else { shortcuts.style.display = ''; if (section) section.style.display = ''; }
      }

      if (isMobile) {
        codeSection.style.flex = '';
        preview.style.flex = '';
        if (!wrapper.classList.contains('preview-fullscreen-mode') && !wrapper.classList.contains('editor-fullscreen-mode')) {
          bottomNav && (bottomNav.style.display = 'flex');
          header && (header.style.display = '');
          sidebar && (sidebar.style.display = 'none');
          // تغيّر الحجم (شريط العنوان أو لوحة المفاتيح) لا يجب أن يخفي المعاينة المفتوحة
          preview && (preview.style.display = main.classList.contains('preview-mode') ? '' : 'none');
          resizer && (resizer.style.display = 'none');
          main.style.paddingBottom = '';
        } else {
          bottomNav && (bottomNav.style.display = 'none');
          main.style.paddingBottom = '0';
        }
      } else {
        bottomNav && (bottomNav.style.display = 'none');
        main.style.paddingBottom = '';
        if (wrapper.classList.contains('preview-fullscreen-mode')) {
          header && (header.style.display = 'none');
          sidebar && (sidebar.style.display = 'none');
          toolbar && (toolbar.style.display = 'none');
        } else if (wrapper.classList.contains('editor-fullscreen-mode')) {
          header && (header.style.display = 'none');
          sidebar && (sidebar.style.display = 'none');
          toolbar && (toolbar.style.display = 'none');
          preview && (preview.style.display = 'none');
          resizer && (resizer.style.display = 'none');
        } else {
          header && (header.style.display = '');
          sidebar && (sidebar.style.display = '');
          toolbar && (toolbar.style.display = '');
          preview && (preview.style.display = '');
          resizer && (resizer.style.display = '');
        }
        main.classList.remove('preview-mode');
        toolbar && toolbar.classList.remove('mobile-hidden');
      }
      setTimeout(function(){ TicoEditor.editor.requestMeasure(); }, 100);
    }
  };

  /* ============================================================
     Console controller — مصدر واحد للحقيقة (open / expanded / height)
     ============================================================ */
  TicoEditor.preview.console = (function(){
    var st = { open: false, expanded: false, height: 220 };
    var MIN_H = 90;

    function $(id){ return document.getElementById(id); }

    function maxHeight(){
      var body = $('previewBody') || (document.querySelector('.preview-body'));
      var h = body ? body.getBoundingClientRect().height : 500;
      return Math.max(MIN_H + 40, h - 90);
    }

    function render(){
      var panel = $('consolePanel');
      var body = $('previewBody') || document.querySelector('.preview-body');
      var btn = $('toggleConsoleBtn');
      var expandBtn = $('consoleExpandBtn');
      if (!panel) return;
      panel.classList.toggle('open', st.open);
      panel.classList.toggle('expanded', st.open && st.expanded);
      if (body) body.classList.toggle('console-expanded', st.open && st.expanded);
      panel.style.setProperty('--console-h', st.height + 'px');
      if (btn) {
        btn.classList.toggle('active', st.open);
        btn.setAttribute('aria-pressed', st.open ? 'true' : 'false');
      }
      if (expandBtn) {
        var on = st.open && st.expanded;
        expandBtn.innerHTML = on ? '<i data-lucide="minimize-2"></i>' : '<i data-lucide="maximize-2"></i>';
        expandBtn.title = on ? 'تصغير الطرفية' : 'توسيع الطرفية';
        expandBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
        TicoEditor.refreshIcons();
      }
      setTimeout(function(){ TicoEditor.editor.requestMeasure(); }, 60);
    }

    var api = {
      isOpen: function(){ return st.open; },
      isExpanded: function(){ return st.open && st.expanded; },
      setOpen: function(v){
        st.open = !!v;
        if (!st.open) st.expanded = false;
        render();
        if (st.open) {
          var out = $('consoleOutput');
          if (out) out.scrollTop = out.scrollHeight;
        }
      },
      toggle: function(){ api.setOpen(!st.open); },
      setExpanded: function(v){
        if (v && !st.open) st.open = true;
        st.expanded = !!v;
        render();
      },
      setHeight: function(h){
        st.height = Math.min(maxHeight(), Math.max(MIN_H, Math.round(h)));
        render();
      },

      init: function(){
        var toggleBtn = $('toggleConsoleBtn');
        var closeBtn = $('consoleCloseBtn');
        var clearBtn = $('consoleClearBtn');
        var expandBtn = $('consoleExpandBtn');
        var copyBtn = $('consoleCopyBtn');
        var handle = $('consoleResizer');
        var out = $('consoleOutput');

        function press(btn, fn){
          if (!btn) return;
          btn.addEventListener('click', function(e){
            e.preventDefault();
            fn();
            // لا يبقى الزر "محدداً" بصرياً بعد النقر
            try { this.blur(); } catch(err) {}
          });
        }
        press(toggleBtn, function(){ api.toggle(); });
        press(closeBtn, function(){ api.setOpen(false); });
        press(clearBtn, function(){ TicoEditor.preview.clearConsole(); });
        press(expandBtn, function(){ api.setExpanded(!st.expanded); });
        press(copyBtn, async function(){
          var text = TicoEditor.preview.consoleAsText(false);
          if (!text) { TicoEditor.toast('الطرفية فارغة — لا يوجد ما يُنسخ', 'info'); return; }
          var ok = await TicoEditor.copyText(text);
          TicoEditor.toast(ok ? 'تم نسخ محتوى الطرفية' : 'تعذر النسخ — حدد النص يدوياً', ok ? 'success' : 'error');
        });

        // نسخ رسالة واحدة
        if (out) out.addEventListener('click', async function(e){
          var b = e.target.closest ? e.target.closest('.console-line-copy') : null;
          if (!b) return;
          var line = b.closest('.console-line');
          if (!line || !line.__msg) return;
          var ok = await TicoEditor.copyText(line.__msg.text);
          TicoEditor.toast(ok ? 'تم نسخ الرسالة' : 'تعذر النسخ', ok ? 'success' : 'error', 1600);
        });

        // السحب لتغيير الارتفاع (ماوس + لمس) — Pointer Events
        if (handle) {
          var dragging = false, startY = 0, startH = 0, pid = null;
          handle.addEventListener('pointerdown', function(e){
            if (!st.open || st.expanded) return;
            dragging = true; pid = e.pointerId;
            startY = e.clientY; startH = st.height;
            try { handle.setPointerCapture(pid); } catch(err) {}
            handle.classList.add('dragging');
            document.body.style.userSelect = 'none';
            e.preventDefault();
          });
          handle.addEventListener('pointermove', function(e){
            if (!dragging || e.pointerId !== pid) return;
            st.height = Math.min(maxHeight(), Math.max(MIN_H, startH + (startY - e.clientY)));
            var panel = $('consolePanel');
            if (panel) panel.style.setProperty('--console-h', st.height + 'px');
          });
          function end(e){
            if (!dragging) return;
            dragging = false;
            try { handle.releasePointerCapture(pid); } catch(err) {}
            handle.classList.remove('dragging');
            document.body.style.userSelect = '';
            TicoEditor.editor.requestMeasure();
          }
          handle.addEventListener('pointerup', end);
          handle.addEventListener('pointercancel', end);
          handle.addEventListener('lostpointercapture', end);
          // لوحة المفاتيح: أسهم لأعلى/أسفل
          handle.addEventListener('keydown', function(e){
            if (e.key === 'ArrowUp') { api.setHeight(st.height + 24); e.preventDefault(); }
            else if (e.key === 'ArrowDown') { api.setHeight(st.height - 24); e.preventDefault(); }
          });
        }

        // إعادة ضبط الارتفاع عند تغيّر حجم النافذة
        window.addEventListener('resize', function(){
          if (st.open && st.height > maxHeight()) api.setHeight(maxHeight());
        }, { passive: true });

        render();
      }
    };
    return api;
  })();

  console.log('[TicoEditor] 07-preview loaded');
})();