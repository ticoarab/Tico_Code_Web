/**
 * 04-modal.js — Modal + Popup + Navigation + Router (SPA URLs)
 * X فقط للإغلاق — النقر على الـ overlay لا يُغلق النافذة
 * Autofocus على الكمبيوتر فقط (ليس على الجوال)
 * Router uses history.pushState for clean URLs
 */
(function(){
  'use strict';

  /* ============================================================
     Router — SPA with pushState
     ============================================================ */
  Tico.router = {
    buildURL: function(pageId, tab) {
      if (!pageId || pageId === 'home') return '/dashboard';
      if (pageId === 'settings' && tab) return '/dashboard/settings/' + tab;
      return '/dashboard/' + pageId;
    },

    parseURL: function(pathname) {
      if (!pathname) pathname = '/dashboard';

      // Strip trailing slash (except root)
      if (pathname.length > 1 && pathname.endsWith('/')) {
        pathname = pathname.slice(0, -1);
      }

      // Normalize /dashboard/index.html → /dashboard
      if (pathname === '/dashboard/index.html') {
        return { page: 'home', tab: null };
      }

      if (pathname === '/dashboard') {
        return { page: 'home', tab: null };
      }

      // /dashboard/settings/{tab}
      var settingsMatch = pathname.match(/^\/dashboard\/settings\/([a-z]+)$/);
      if (settingsMatch) {
        return { page: 'settings', tab: settingsMatch[1] };
      }

      // /dashboard/settings
      if (pathname === '/dashboard/settings') {
        return { page: 'settings', tab: null };
      }

      // /dashboard/projects, /dashboard/subscription, /dashboard/admin
      var simpleMatch = pathname.match(/^\/dashboard\/([a-z]+)$/);
      if (simpleMatch) {
        return { page: simpleMatch[1], tab: null };
      }

      // Unknown → home
      return { page: 'home', tab: null };
    },

    navigate: function(pageId, tab, options) {
      options = options || {};
      if (!pageId) pageId = 'home';
      tab = tab || null;

      var path = this.buildURL(pageId, tab);

      // Don't push if already there
      if (!options.replace && window.location.pathname === path) {
        Tico.nav.applyState(pageId, tab);
        return;
      }

      var stateObj = { ticoPage: pageId, ticoTab: tab };
      try {
        if (options.replace) {
          history.replaceState(stateObj, '', path);
        } else {
          history.pushState(stateObj, '', path);
        }
      } catch (e) {
        // History API might fail (rare) — continue with state change
        console.warn('[Router] history push failed:', e);
      }

      Tico.nav.applyState(pageId, tab);
    },

    applyFromState: function(state) {
      if (!state || !state.ticoPage) {
        Tico.nav.applyState('home', null);
        return;
      }

      var pageId = state.ticoPage;
      var tab = state.ticoTab || null;

      // Desktop: settings should never show a tab
      // (desktop shows grid 2x2, no mobile tabs)
      if (pageId === 'settings' && tab && window.innerWidth > 900) {
        try {
          history.replaceState(
            { ticoPage: 'settings', ticoTab: null },
            '',
            '/dashboard/settings'
          );
        } catch (e) {}
        tab = null;
      }

      Tico.nav.applyState(pageId, tab);
    },

    init: function() {
      var self = this;

      // Popstate — browser back/forward
      window.addEventListener('popstate', function(e) {
        if (e.state && e.state.ticoPage) {
          self.applyFromState(e.state);
        } else {
          // State lost (refresh or direct load) → parse URL
          var parsed = self.parseURL(window.location.pathname);
          self.applyFromState({ ticoPage: parsed.page, ticoTab: parsed.tab });
        }
      });

      // Apply initial state
      var initial = this.parseURL(window.location.pathname);

      // Normalize URL (e.g. /dashboard/ → /dashboard)
      var normalized = this.buildURL(initial.page, initial.tab);
      try {
        history.replaceState(
          { ticoPage: initial.page, ticoTab: initial.tab || null },
          '',
          normalized
        );
      } catch (e) {}

      this.applyFromState({
        ticoPage: initial.page,
        ticoTab: initial.tab
      });
    }
  };

  /* ============================================================
     Modal
     ============================================================ */
  Tico.modal = {
    open: function(id) {
      var m = document.getElementById(id);
      if (!m) return;
      if (!document.querySelector('.modal.show')) {
        Tico.state.modalScrollY = window.pageYOffset || 0;
        document.body.classList.add('modal-open');
      }
      m.classList.add('show');
      m.setAttribute('aria-hidden', 'false');
      Tico.refreshIcons();

      // Auto-focus ONLY on desktop (mobile shouldn't open keyboard)
      var isTouch = false;
      try {
        isTouch = window.matchMedia('(hover: none) and (pointer: coarse)').matches;
      } catch (e) {}

      if (!isTouch) {
        setTimeout(function() {
          var first = m.querySelector('input:not([type="hidden"]):not([readonly]):not([disabled]), textarea, select');
          if (first && typeof first.focus === 'function') {
            try { first.focus({ preventScroll: true }); } catch (e) {}
          }
        }, 120);
      }
    },

    close: function(id) {
      var m = document.getElementById(id);
      if (!m) return;
      m.classList.remove('show');
      m.setAttribute('aria-hidden', 'true');
      setTimeout(function() {
        if (!document.querySelector('.modal.show') && !document.querySelector('.popup-overlay.show')) {
          document.body.classList.remove('modal-open');
          window.scrollTo(0, Tico.state.modalScrollY);
        }
      }, 50);
    },

    closeAll: function() {
      Tico.$$('.modal.show').forEach(function(m) {
        m.classList.remove('show');
        m.setAttribute('aria-hidden', 'true');
      });
      if (!document.querySelector('.popup-overlay.show')) {
        document.body.classList.remove('modal-open');
        window.scrollTo(0, Tico.state.modalScrollY);
      }
    }
  };

  /* ============================================================
     Popup
     ============================================================ */
  Tico.popupClose = function() {
    var el = document.getElementById('popupOverlay');
    if (el) el.classList.remove('show');
    if (!document.querySelector('.modal.show')) {
      document.body.classList.remove('modal-open');
    }
  };

  /* ============================================================
     Navigation
     ============================================================ */
  var PAGE_TITLES = {
    home: 'لوحة التحكم — تيكو كود',
    projects: 'المشاريع — تيكو كود',
    subscription: 'الاشتراك — تيكو كود',
    settings: 'الإعدادات — تيكو كود',
    admin: 'لوحة المشرف — تيكو كود'
  };

  Tico.nav = {
    /**
     * Public API — navigates with history + applies state
     */
    switch: function(pageId, tab) {
      Tico.router.navigate(pageId, tab);
    },

    /**
     * Internal — applies state WITHOUT touching history
     * Called by router on init/popstate
     */
    applyState: function(pageId, tab) {
      if (!pageId) pageId = 'home';

      // Admin guard
      if (pageId === 'admin' && !Tico.state.isAdmin) {
        Tico.toast('warning', 'هذه الصفحة للمشرفين فقط');
        try {
          history.replaceState({ ticoPage: 'home', ticoTab: null }, '', '/dashboard');
        } catch (e) {}
        pageId = 'home';
        tab = null;
      }

      var page = document.getElementById('page-' + pageId);
      if (!page) {
        // Fallback to home if page doesn't exist
        pageId = 'home';
        page = document.getElementById('page-home');
        if (!page) return;
      }

      // Toggle active page
      Tico.$$('.page').forEach(function(p) {
        p.classList.toggle('active', p.id === 'page-' + pageId);
      });

      // Toggle active nav items
      Tico.$$('.sidebar-nav a[data-page], .bottom-nav a[data-page]').forEach(function(a) {
        a.classList.toggle('active', a.getAttribute('data-page') === pageId);
      });

      Tico.state.currentPage = pageId;

      // Update document title
      if (PAGE_TITLES[pageId]) {
        document.title = PAGE_TITLES[pageId];
      }

      // Scroll to top
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Call page loader
      if (pageId === 'home') {
        if (typeof Tico.loadHomePage === 'function') Tico.loadHomePage();
      } else if (pageId === 'projects') {
        if (typeof Tico.loadProjectsPage === 'function') Tico.loadProjectsPage();
      } else if (pageId === 'subscription') {
        if (typeof Tico.loadSubscriptionPage === 'function') Tico.loadSubscriptionPage();
      } else if (pageId === 'settings') {
        if (typeof Tico.loadSettingsPage === 'function') Tico.loadSettingsPage();
        // Apply mobile tab (if any) after settings render
        if (Tico.settings && typeof Tico.settings.showSettingsTab === 'function') {
          Tico.settings.showSettingsTab(tab || null);
        }
      } else if (pageId === 'admin') {
        if (typeof Tico.loadAdminPage === 'function') Tico.loadAdminPage();
      }
    }
  };

  /* ============================================================
     Init
     ============================================================ */
  function initModalSystem() {
    document.addEventListener('click', function(e) {
      // Close button [data-close-modal]
      var closeBtn = e.target.closest('[data-close-modal]');
      if (closeBtn) {
        e.preventDefault();
        var id = closeBtn.getAttribute('data-close-modal');
        if (id) Tico.modal.close(id);
        return;
      }

      // Popup close
      if (e.target.closest('#popupCloseBtn')) {
        e.preventDefault();
        if (typeof Tico.popupAck === 'function') {
          Tico.popupAck();
        } else {
          Tico.popupClose();
        }
        return;
      }
    });

    // ESC closes modals
    document.addEventListener('keydown', function(e) {
      if (e.key !== 'Escape') return;

      var openModal = document.querySelector('.modal.show');
      if (openModal) {
        e.preventDefault();
        Tico.modal.close(openModal.id);
      }
    });
  }

  function initNavigation() {
    // Page links (sidebar + bottom nav) — SPA navigate
    document.addEventListener('click', function(e) {
      var pageLink = e.target.closest('[data-page]');
      if (pageLink) {
        // Allow browser default for modifier clicks / middle / right
        if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) {
          return;
        }
        e.preventDefault();
        Tico.nav.switch(pageLink.getAttribute('data-page'));
        return;
      }

      // [data-nav] buttons (e.g. "عرض الكل" in home)
      var navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        e.preventDefault();
        Tico.nav.switch(navBtn.getAttribute('data-nav'));
      }
    });

    // Brand → home
    var brand = document.getElementById('headerBrand');
    if (brand) brand.addEventListener('click', function(e) {
      e.preventDefault();
      Tico.nav.switch('home');
    });

    // User chip → settings
    var chip = document.getElementById('userChip');
    if (chip) chip.addEventListener('click', function(e) {
      e.preventDefault();
      Tico.nav.switch('settings');
    });
  }

  Tico.modal.init = function() {
    initModalSystem();
    initNavigation();
    console.log('[Tico] 04-modal + nav + router loaded');
  };
})();