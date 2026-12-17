/**
 * 01-core.js — State + Constants + Helpers + Toast + Number format
 *
 * Stage 2 (final):
 *  - نظام الأرقام الموحد: يُطبَّق تلقائياً على كل أرقام الصفحة (ما عدا المعاينة والكود)
 *    عبر TicoEditor.initNumberLocalizer() — يعتمد على تفضيل numberFormat من قاعدة البيانات
 *  - lastSavedAt + عرضه في الهيدر ("آخر حفظ للمشروع")
 *  - savedPreferencesSnapshot للتنبيه عند إغلاق الإعدادات
 *  - COMPRESSED_FOLDER_TYPES: plain / zip / targz
 *  - copyText + حافظة داخلية (لصق بدون صلاحيات)
 */
(function(){
  'use strict';

  window.TicoEditor = window.TicoEditor || {};

  /* ============================================================
     STATE
     ============================================================ */
  TicoEditor.state = {
    owner: '',
    user: null,
    plan: 'free',
    projectIdentifier: '',
    projectName: 'مشروع غير معروف',
    files: {},
    originalFiles: {},
    currentFile: 'index.html',
    unsavedFiles: {},
    preferences: {
      theme: 'system',
      numberFormat: 'western',
      fontSize: 14,
      autoSave: true,
      saveInterval: 60,
      saveMode: 'unspecified',
      autoSaveNotify: true
    },
    saveMode: 'unspecified',
    autoSaveNotify: true,
    lastSavedAt: null,
    savedPreferencesSnapshot: null,
    editorLoadedFile: null,
    isEditorReady: false,
    autoSaveTimer: null,
    isBuilding: false,
    currentTaskId: null,
    currentBuildType: 'html',
    buildAbortRequested: false,
    pollInterval: null,
    lastBuiltHtml: null,
    lastBuiltFileName: '',
    lastBuiltBlob: null,
    lastExportState: {
      appName: '',
      packageName: '',
      iconDataUrl: '',
      iconFileName: ''
    },
    currentIconDataUrl: '',
    activeSearchTerm: '',
    activeReplaceFind: '',
    activeReplaceWith: '',
    activeSearchCaseSensitive: false,
    activeReplaceCaseSensitive: false,
    currentDevice: 'desktop',
    lastFullscreenDevice: 'desktop',
    customWidth: 800,
    customHeight: 600,
    consoleMessages: [],
    modalScrollY: 0,
    pendingSaveModeResolve: null,
    pendingClearFile: null,
    draftPreferences: null,
    selectedOption: 'html',
    isClosingIntentionally: false,
    compressedFolderType: 'zip',
    compressedFolderName: '',
    internalClipboard: ''
  };

  /* ============================================================
     CONSTANTS
     ============================================================ */
  TicoEditor.const = {
    API_PHP_BASE: window.location.origin + '/api/',
    API_BASE_URL: 'https://builder.ticoarab.com/',
    PROJECTS_PAGE_URL: '/dashboard',
    SUBSCRIPTION_URL: '/dashboard/subscription',
    VERSION_LABEL: '0.2',
    COMPANY_NAME: 'تيكو عرب',
    PREF_KEYS: [
      'theme',
      'numberFormat',
      'fontSize',
      'autoSave',
      'saveInterval',
      'saveMode',
      'autoSaveNotify'
    ],
    COMPRESSED_FOLDER_TYPES: {
      files: {
        id: 'files',
        label: 'ملفات منفصلة',
        desc: 'ينزّل كل ملف على حدة دفعة واحدة'
      },
      zip: {
        id: 'zip',
        label: 'ZIP',
        desc: 'ملف مضغوط واحد يعمل على كل الأجهزة'
      },
      targz: {
        id: 'targz',
        label: 'TAR.GZ',
        desc: 'أرشيف مضغوط لأنظمة Linux و macOS'
      }
    }
  };

  /* ============================================================
     DOM HELPERS
     ============================================================ */
  TicoEditor.$ = function(s, c){ return (c || document).querySelector(s); };
  TicoEditor.$$ = function(s, c){ return Array.from((c || document).querySelectorAll(s)); };

  TicoEditor.escapeHtml = function(text){
    if (text === null || text === undefined) return '';
    var d = document.createElement('div');
    d.textContent = String(text);
    return d.innerHTML;
  };

  /* ============================================================
     NUMBER FORMAT — matches Dashboard's behavior
     ============================================================ */
  var ARABIC_DIGITS = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];

  TicoEditor.getNumberFormat = function() {
    var prefs = TicoEditor.state.preferences;
    if (prefs && prefs.numberFormat === 'arabic') return 'arabic';
    return 'western';
  };

  TicoEditor.convertDigits = function(str) {
    if (str === null || str === undefined) return '';
    var s = String(str);
    if (TicoEditor.getNumberFormat() !== 'arabic') return s;
    return s.replace(/[0-9]/g, function(d) { return ARABIC_DIGITS[parseInt(d, 10)]; });
  };

  TicoEditor.formatNumber = function(n) {
    var formatted = new Intl.NumberFormat('en-US').format(Number(n) || 0);
    return TicoEditor.convertDigits(formatted);
  };

  TicoEditor.formatTime = function(date) {
    var d = date instanceof Date ? date : new Date();
    try {
      var h = String(d.getHours()).padStart(2, '0');
      var m = String(d.getMinutes()).padStart(2, '0');
      var s = String(d.getSeconds()).padStart(2, '0');
      return TicoEditor.convertDigits(h + ':' + m + ':' + s);
    } catch(e) {
      return TicoEditor.convertDigits('00:00:00');
    }
  };

  TicoEditor.formatDate = function(date) {
    if (!date) return '—';
    try {
      var d = date instanceof Date ? date : new Date(date);
      if (isNaN(d.getTime())) return '—';
      var day = d.getDate();
      var monthNames = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
      var month = monthNames[d.getMonth()];
      var year = d.getFullYear();
      return TicoEditor.formatNumber(day).replace(/,/g, '') + ' ' + month + ' ' + TicoEditor.convertDigits(String(year));
    } catch(e) { return '—'; }
  };

  TicoEditor.formatRelative = function(input) {
    if (!input) return '';
    try {
      var d = input instanceof Date ? input : new Date(input);
      var diff = Math.floor((Date.now() - d.getTime()) / 1000);
      if (diff < 5) return 'الآن';
      if (diff < 60) return TicoEditor.formatNumber(diff) + ' ثانية';
      if (diff < 3600) return TicoEditor.formatNumber(Math.floor(diff / 60)) + ' دقيقة';
      if (diff < 86400) return TicoEditor.formatNumber(Math.floor(diff / 3600)) + ' ساعة';
      if (diff < 604800) return TicoEditor.formatNumber(Math.floor(diff / 86400)) + ' يوم';
      return TicoEditor.formatDate(d);
    } catch(e) { return ''; }
  };

  /** يحوّل تاريخ الخادم (UTC بصيغة "YYYY-MM-DD HH:MM:SS") إلى Date */
  TicoEditor.parseServerDate = function(str) {
    if (!str) return null;
    var s = String(str).trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  };

  /* ------------------------------------------------------------
     Number localizer — يطبّق نظام الأرقام على كل نصوص الصفحة
     (باستثناء: المعاينة، محرر الكود، حقول الإدخال، نصوص الطرفية)
     ------------------------------------------------------------ */
  var SKIP_SELECTOR = '#codeMirrorContainer, #previewFrame, .cm-editor, script, style, textarea, input, .console-text, [data-no-localize]';
  var localizerObserver = null;
  var localizerQueue = [];
  var localizerScheduled = false;

  function nodeShouldSkip(el) {
    return !el || (el.closest && !!el.closest(SKIP_SELECTOR));
  }

  function localizeTextNode(n) {
    if (!n || n.nodeType !== 3) return;
    if (nodeShouldSkip(n.parentElement)) return;
    var cur = n.nodeValue;
    if (n.__ticoSet !== undefined && cur === n.__ticoSet) {
      // قيمتنا نحن — أعد الاشتقاق من الأصل (يدعم تبديل التنسيق)
      var again = TicoEditor.convertDigits(n.__ticoOrig);
      if (again !== cur) { n.__ticoSet = again; n.nodeValue = again; }
      return;
    }
    n.__ticoOrig = cur;
    var out = TicoEditor.convertDigits(cur);
    n.__ticoSet = out;
    if (out !== cur) n.nodeValue = out;
  }

  function localizeTree(root) {
    if (!root) return;
    if (root.nodeType === 3) { localizeTextNode(root); return; }
    if (root.nodeType !== 1 || nodeShouldSkip(root)) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: function(node) {
        if (node.nodeType === 1) {
          return node.matches(SKIP_SELECTOR) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n;
    while ((n = walker.nextNode())) localizeTextNode(n);
  }

  function flushLocalizerQueue() {
    localizerScheduled = false;
    var q = localizerQueue;
    localizerQueue = [];
    for (var i = 0; i < q.length; i++) {
      try { localizeTree(q[i]); } catch(e) {}
    }
  }

  function queueLocalize(node) {
    localizerQueue.push(node);
    if (!localizerScheduled) {
      localizerScheduled = true;
      (window.requestAnimationFrame || setTimeout)(flushLocalizerQueue);
    }
  }

  TicoEditor.initNumberLocalizer = function() {
    if (localizerObserver || !document.body) return;
    localizeTree(document.body);
    localizerObserver = new MutationObserver(function(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'characterData') queueLocalize(m.target);
        else if (m.type === 'childList') {
          for (var j = 0; j < m.addedNodes.length; j++) queueLocalize(m.addedNodes[j]);
        }
      }
    });
    localizerObserver.observe(document.body, { childList: true, characterData: true, subtree: true });
  };

  /** يُستدعى بعد تحميل التفضيلات أو تغييرها */
  TicoEditor.refreshNumberFormat = function() {
    if (!document.body) return;
    localizeTree(document.body);
  };

  /* ============================================================
     PREFERENCES — merge / compare / snapshot
     ============================================================ */
  TicoEditor.mergePreferences = function(remote) {
    var defaults = {
      theme: 'system',
      numberFormat: 'western',
      fontSize: 14,
      autoSave: true,
      saveInterval: 60,
      saveMode: 'unspecified',
      autoSaveNotify: true
    };
    var merged = Object.assign({}, defaults);
    if (remote && typeof remote === 'object') {
      Object.keys(remote).forEach(function(k) {
        if (remote[k] !== null && remote[k] !== undefined) merged[k] = remote[k];
      });
    }
    if (['current', 'all', 'unspecified'].indexOf(merged.saveMode) === -1) merged.saveMode = 'unspecified';
    return merged;
  };

  TicoEditor.preferencesEqual = function(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    var keys = TicoEditor.const.PREF_KEYS;
    for (var i = 0; i < keys.length; i++) {
      if (a[keys[i]] !== b[keys[i]]) return false;
    }
    return true;
  };

  TicoEditor.snapshotPreferences = function() {
    return TicoEditor.mergePreferences(TicoEditor.state.preferences);
  };

  TicoEditor.hasUnsavedPreferenceChanges = function() {
    var draft = TicoEditor.state.draftPreferences;
    var snapshot = TicoEditor.state.savedPreferencesSnapshot;
    if (!draft || !snapshot) return false;
    return !TicoEditor.preferencesEqual(draft, snapshot);
  };

  /* ============================================================
     TOAST
     ============================================================ */
  TicoEditor.toast = function(message, type, duration){
    type = type || 'info';
    duration = duration || 2800;
    var icons = {
      success: 'check-circle-2',
      error: 'x-circle',
      warning: 'alert-triangle',
      info: 'info',
      'auto-save': 'save'
    };
    var container = document.getElementById('toastContainer');
    if (!container) return;
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = '<i data-lucide="' + (icons[type] || 'info') + '"></i>' +
                   '<span>' + TicoEditor.escapeHtml(TicoEditor.convertDigits(message)) + '</span>';
    container.appendChild(el);
    TicoEditor.refreshIcons();
    setTimeout(function(){
      el.classList.add('hiding');
      setTimeout(function(){ if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }, duration);
  };

  /* ============================================================
     ICONS
     ============================================================ */
  TicoEditor.refreshIcons = function(){
    if (window.lucide && window.lucide.createIcons) {
      try { window.lucide.createIcons(); } catch(e){}
    }
  };

  /* ============================================================
     USER / PROJECT
     ============================================================ */
  TicoEditor.getCurrentUser = function(){
    var data = localStorage.getItem('user');
    if (!data) return null;
    try { return JSON.parse(data); } catch(e){ return null; }
  };

  TicoEditor.getProjectIdentifier = function(){
    var params = new URLSearchParams(window.location.search);
    return params.get('project') || '';
  };

  /* ============================================================
     CLIPBOARD (نسخ + حافظة داخلية للصق بدون صلاحيات)
     ============================================================ */
  TicoEditor.setInternalClipboard = function(text) {
    TicoEditor.state.internalClipboard = String(text == null ? '' : text);
    try { sessionStorage.setItem('tico_editor_clip', TicoEditor.state.internalClipboard); } catch(e){}
  };

  TicoEditor.getInternalClipboard = function() {
    if (TicoEditor.state.internalClipboard) return TicoEditor.state.internalClipboard;
    try {
      var v = sessionStorage.getItem('tico_editor_clip');
      if (v) { TicoEditor.state.internalClipboard = v; return v; }
    } catch(e){}
    return '';
  };

  TicoEditor.copyText = async function(text) {
    text = String(text == null ? '' : text);
    var ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch(e) { ok = false; }
    if (!ok) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch(e) { ok = false; }
    }
    if (ok) TicoEditor.setInternalClipboard(text);
    return ok;
  };

  /* ============================================================
     ARABIC TRANSLITERATION
     ============================================================ */
  var TRANSLIT_MAP = {
    'ا':'a','أ':'a','إ':'i','آ':'a','ء':'e','ب':'b','ت':'t','ث':'th','ج':'j','ح':'h','خ':'kh',
    'د':'d','ذ':'dh','ر':'r','ز':'z','س':'s','ش':'sh','ص':'s','ض':'d','ط':'t','ظ':'z','ع':'a',
    'غ':'gh','ف':'f','ق':'q','ك':'k','ل':'l','م':'m','ن':'n','ه':'h','و':'w','ي':'y','ى':'a',
    'ة':'h','ئ':'e','ؤ':'o','ﻻ':'la','٠':'0','١':'1','٢':'2','٣':'3','٤':'4','٥':'5','٦':'6',
    '٧':'7','٨':'8','٩':'9','۰':'0','۱':'1','۲':'2','۳':'3','۴':'4','۵':'5','۶':'6','۷':'7','۸':'8','۹':'9'
  };

  TicoEditor.transliterateArabic = function(str){
    if (!str) return '';
    var r = '';
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (TRANSLIT_MAP[ch] !== undefined) r += TRANSLIT_MAP[ch];
      else if (/[a-zA-Z0-9]/.test(ch)) r += ch;
      else if (ch === ' ' || ch === '-' || ch === '_') r += '_';
    }
    return r;
  };

  TicoEditor.generatePackageNameFromProject = function(name){
    var base = TicoEditor.transliterateArabic(name || '')
      .toLowerCase().replace(/[^a-z0-9._]/g,'').replace(/[._]+/g,'').replace(/^[0-9]+/,'');
    if (!base) base = 'app';
    if (base.length > 30) base = base.substring(0, 30);
    return 'com.ticocode.' + base;
  };

  /** اسم ملف/مجلد آمن للتنزيل (يحافظ على الأحرف العربية) */
  TicoEditor.safeFileName = function(name, fallback){
    var s = String(name || '').trim()
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
      .replace(/\s+/g, '_')
      .replace(/^\.+/, '')
      .substring(0, 80);
    return s || fallback || 'project';
  };

  /* ============================================================
     FILE HELPERS
     ============================================================ */
  TicoEditor.getFileIconName = function(filename){
    var ext = filename.split('.').pop().toLowerCase();
    if (ext === 'html' || ext === 'htm') return 'code-2';
    if (ext === 'css') return 'palette';
    if (ext === 'js') return 'braces';
    if (ext === 'json') return 'file-json';
    if (ext === 'txt') return 'file-text';
    return 'file-code-2';
  };

  TicoEditor.getFileLangLabel = function(filename){
    var ext = filename.split('.').pop().toLowerCase();
    if (ext === 'html' || ext === 'htm') return 'HTML';
    if (ext === 'css') return 'CSS';
    if (ext === 'js') return 'JS';
    if (ext === 'json') return 'JSON';
    return ext.toUpperCase();
  };

  /* ============================================================
     LAST-SAVED UI (header)
     ============================================================ */
  TicoEditor.updateLastSavedUI = function() {
    var el = document.getElementById('lastSavedTime');
    if (!el) return;
    if (!TicoEditor.state.lastSavedAt) {
      el.textContent = 'آخر حفظ للمشروع: لم يتم بعد';
      el.title = '';
      return;
    }
    var when = TicoEditor.state.lastSavedAt;
    var datePart = TicoEditor.formatDate(when);
    var timePart = TicoEditor.formatTime(when);
    el.textContent = 'آخر حفظ للمشروع: ' + timePart + ' — ' + datePart;
    el.title = 'آخر حفظ للمشروع: ' + datePart + ' ' + timePart;
  };

  TicoEditor.markSavedNow = function() {
    TicoEditor.state.lastSavedAt = new Date();
    TicoEditor.updateLastSavedUI();
  };

  console.log('[TicoEditor] 01-core loaded');
})();