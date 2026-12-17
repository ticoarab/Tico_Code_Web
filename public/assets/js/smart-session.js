/**
 * public/assets/js/smart-session.js
 * كاشف الجلسة المشترك — يعمل على كل الصفحات العامة
 */
(function () {
  'use strict';

  var API = '/api';
  var CACHE_KEY = 'tico_cached_plan';
  var CACHE_TTL = 30000;
  var REDIRECTABLE_PATHS = [
    '/', '/index.html',
    '/pricing',
    '/html-to-apk',
    '/html-to-exe',
    '/help'
  ];

  var lastCheckAt = 0;

  function emit(state, data) {
    try {
      window.dispatchEvent(new CustomEvent('tico:session', {
        detail: { state: state, data: data || null }
      }));
    } catch (e) {}
  }

  function setPlan(plan, data) {
    document.documentElement.setAttribute('data-plan', plan);
    if (data) {
      window.__TICO_SESSION__ = data;
      try { localStorage.setItem(CACHE_KEY, plan); } catch (e) {}
    }
    emit(data ? 'logged-in' : 'guest', data);
  }

  function normalizePath(p) {
    if (!p) return '/';
    if (p.length > 1 && p.charAt(p.length - 1) === '/') return p.slice(0, -1);
    return p;
  }

  function isRedirectablePage() {
    var p = normalizePath(window.location.pathname);
    return REDIRECTABLE_PATHS.indexOf(p) !== -1;
  }

  function applyCachedPlan() {
    try {
      var cached = localStorage.getItem(CACHE_KEY);
      if (cached === 'guest' || cached === 'free' || cached === 'pro' || cached === 'business') {
        document.documentElement.setAttribute('data-plan', cached);
      }
    } catch (e) {}
  }

  function clearCachedPlan() {
    try { localStorage.removeItem(CACHE_KEY); } catch (e) {}
  }

  async function checkSession(force) {
    var now = Date.now();
    if (!force && now - lastCheckAt < 2000) return;
    lastCheckAt = now;

    var response;
    try {
      response = await fetch(API + '/check-session?_=' + now, {
        credentials: 'include',
        headers: { 'Accept': 'application/json' }
      });
    } catch (e) {
      console.warn('[smart-session] network error:', e);
      return;
    }

    if (response.status === 401) {
      setPlan('guest', null);
      return;
    }

    if (!response.ok) {
      console.warn('[smart-session] check failed:', response.status);
      return;
    }

    var data = null;
    try { data = await response.json(); } catch (e) { return; }

    if (!data || data.success !== true || data.loggedIn !== true || !data.user) {
      setPlan('guest', null);
      return;
    }

    var plan = String(data.user.plan || 'free').toLowerCase();
    if (['free', 'pro', 'business'].indexOf(plan) === -1) plan = 'free';

    var behavior = data.redirect_behavior
      || (data.preferences && data.preferences.redirectBehavior)
      || 'landing';

    if (behavior === 'dashboard' && isRedirectablePage()) {
      window.location.replace('/dashboard');
      return;
    }

    setPlan(plan, data);
  }

  applyCachedPlan();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { checkSession(true); });
  } else {
    checkSession(true);
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && Date.now() - lastCheckAt > CACHE_TTL) {
      checkSession(true);
    }
  });

  window.TicoSession = {
    refresh: function () { return checkSession(true); },
    getPlan: function () {
      return document.documentElement.getAttribute('data-plan') || 'unknown';
    },
    clear: function () {
      clearCachedPlan();
      document.documentElement.removeAttribute('data-plan');
      window.__TICO_SESSION__ = null;
      emit('guest', null);
    }
  };
})();