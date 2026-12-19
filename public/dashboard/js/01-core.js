/**
 * 01-core.js — Namespace + State + Constants + Helpers
 * INCLUDES: Number format system (western/arabic) + savePreferences
 *
 * ✅ FIXED: Proper closing of Tico.state and Tico.const objects
 * ✅ FIXED: Removed all syntax errors
 */
(function(){
  'use strict';

  window.Tico = window.Tico || {};

  /* ============================================================
     STATE
     ============================================================ */
  Tico.state = {
    user: null,
    plan: 'free',
    isAdmin: false,
    projects: [],
    projectsLoaded: false,
    subscription: null,
    payments: [],
    points: { gold: 0 },
    preferences: null,
    currentPage: 'home',
    sortOrder: 'newest',
    searchQuery: '',
    editingProjectId: null,
    deletingProjectId: null,
    importFile: null,
    importContent: null,
    usernameTimer: null,
    emailTimer: null,
    notifPollTimer: null,
    notifCheckInFlight: false,
    popupQueue: [],
    popupProcessing: false,
    modalScrollY: 0
  };

  /* ============================================================
     CONSTANTS
     ============================================================ */
  Tico.const = {
    API: '/api/',
    MAX_NAME: 80,
    MAX_DESC: 400,
    MAX_FILE_SIZE: 5 * 1024 * 1024,
    MAX_GOLD: 15,

    PLAN_LIMITS: {
      free: { maxProjects: 20, label: 'Free', labelAr: 'المجانية' },
      pro: { maxProjects: 100, label: 'Pro', labelAr: 'Pro' },
      business: { maxProjects: -1, label: 'Business', labelAr: 'Business' }
    },

    // قواعد النقاط لكل خطة (تُعرض في الواجهة، والخادم هو المرجع الفعلي)
    PLAN_POINTS: {
      free: { weekly: 5, max: 15 },
      pro: { weekly: 20, max: 60 },
      business: { weekly: 0, max: 0 }
    },

    PLAN_FEATURES: {
      free: [
        '20 مشروعاً',
        '5 نقاط بناء كل أسبوع',
        'تجمع حتى 15 نقطة',
        'تصدير HTML مجاني',
        'محرر كامل ومعاينة مباشرة'
      ],
      pro: [
        '100 مشروع',
        '20 نقطة بناء كل أسبوع',
        'تجمع حتى 60 نقطة',
        'بدون إعلانات',
        'بدون علامة Tico Code',
        'تطبيقات تعمل بدون إنترنت',
        'توقيع تلقائي للتطبيق'
      ],
      business: [
        'مشاريع غير محدودة',
        'بناء بدون نظام نقاط (استخدام عادل)',
        'مستخدمون متعددون',
        'تسجيل دخول موحد (SSO)',
        'فواتير رسمية',
        'دعم بأولوية'
      ]
    }
  };

  /* ============================================================
     DOM HELPERS
     ============================================================ */
  Tico.$ = function(s, c) { return (c || document).querySelector(s); };
  Tico.$$ = function(s, c) { return Array.from((c || document).querySelectorAll(s)); };

  Tico.escapeHtml = function(s) {
    if (s == null) return '';
    var d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  };

  /* ============================================================
     Number Format System
     ============================================================ */
  var ARABIC_DIGITS = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];

  Tico.getNumberFormat = function() {
    var prefs = Tico.state.preferences;
    if (prefs && prefs.numberFormat === 'arabic') return 'arabic';
    return 'western';
  };

  Tico.convertDigits = function(str) {
    if (str === null || str === undefined) return '';
    var s = String(str);
    if (Tico.getNumberFormat() !== 'arabic') return s;
    return s.replace(/[0-9]/g, function(d) { return ARABIC_DIGITS[parseInt(d, 10)]; });
  };

  /* ============================================================
     Formatters (respect number format)
     ============================================================ */
  Tico.formatNumber = function(n) {
    var formatted = new Intl.NumberFormat('en-US').format(Number(n) || 0);
    return Tico.convertDigits(formatted);
  };

  Tico.formatDate = function(iso) {
    if (!iso) return '—';
    try {
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      var day = d.getDate();
      var monthNames = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
      var month = monthNames[d.getMonth()];
      var year = d.getFullYear();
      return Tico.formatNumber(day) + ' ' + month + ' ' + Tico.formatNumber(year);
    } catch(e) { return '—'; }
  };

  Tico.formatRelative = function(iso) {
    if (!iso) return '';
    try {
      var diff = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
      if (diff < 60) return 'الآن';
      if (diff < 3600) return 'منذ ' + Tico.formatNumber(Math.floor(diff / 60)) + ' دقيقة';
      if (diff < 86400) return 'منذ ' + Tico.formatNumber(Math.floor(diff / 3600)) + ' ساعة';
      if (diff < 604800) return 'منذ ' + Tico.formatNumber(Math.floor(diff / 86400)) + ' يوم';
      return Tico.formatDate(iso);
    } catch(e) { return ''; }
  };

  Tico.formatAmount = function(cents, currency) {
    if (cents == null) return Tico.convertDigits('$0');
    var amount = (cents / 100).toFixed(2);
    if (amount.endsWith('.00')) amount = amount.slice(0, -3);
    var sym = (currency === 'usd' || !currency) ? '$' : (currency.toUpperCase() + ' ');
    return Tico.convertDigits(sym + amount);
  };

  /* ============================================================
     Save Preferences (DB)
     ============================================================ */
  Tico.savePreferences = async function() {
    var prefs = Tico.state.preferences;
    if (!prefs) return false;
    try {
      var res = await fetch('/api/update-preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ preferences: prefs })
      });
      var data = await res.json().catch(function(){ return null; });
      return !!(res.ok && data && data.success);
    } catch(e) {
      console.error('savePreferences:', e);
      return false;
    }
  };

  /* ============================================================
     Icons
     ============================================================ */
  // دمج استدعاءات تحديث الأيقونات في مسح واحد لكل إطار لتسريع فتح النوافذ والصفحات
  var iconFrame = 0;
  Tico.refreshIcons = function() {
    if (iconFrame) return;
    iconFrame = requestAnimationFrame(function() {
      iconFrame = 0;
      if (window.lucide && window.lucide.createIcons) {
        try { window.lucide.createIcons(); } catch(e) {}
      }
    });
  };

  Tico.iconEl = function(name, cls) {
    var i = document.createElement('i');
    i.setAttribute('data-lucide', name);
    if (cls) i.className = cls;
    return i;
  };

  console.log('[Tico] 01-core loaded');
})();