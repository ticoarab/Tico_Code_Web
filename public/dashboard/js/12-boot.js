/**
 * 12-boot.js — Application bootstrap
 * Router is initialized after session + admin check,
 * so it can decide the correct page from the URL
 */
(function(){
  'use strict';

  async function boot() {
    // 1. Refresh icons immediately
    Tico.refreshIcons();

    // 2. Init theme
    Tico.theme.init();

    // 3. Init modal + nav + router
    Tico.modal.init();

    // 4. Init module-specific handlers
    if (typeof Tico.projectsInit === 'function') Tico.projectsInit();
    if (typeof Tico.accountInit === 'function') Tico.accountInit();
    if (typeof Tico.subscriptionInit === 'function') Tico.subscriptionInit();
    if (typeof Tico.settingsInit === 'function') Tico.settingsInit();
    if (typeof Tico.adminInit === 'function') Tico.adminInit();
    if (typeof Tico.notificationsInit === 'function') Tico.notificationsInit();

    // 5. Load session
    // الطلبان يعملان بالتوازي بدل الانتظار واحداً بعد الآخر
    var adminCheck = Tico.checkAdmin();
    adminCheck.catch(function() {});
    var ok = await Tico.loadSession();
    if (!ok) return;

    // 6. Check admin
    await adminCheck;

    // 7. Init router — this applies the page from the URL
    if (Tico.router && typeof Tico.router.init === 'function') {
      Tico.router.init();
    } else {
      // Fallback — load home
      if (typeof Tico.loadHomePage === 'function') {
        await Tico.loadHomePage();
      }
    }

    // 7.5 روابط خاصة: /.well-known/change-password → /dashboard/settings?action=change-password
    try {
      var params = new URLSearchParams(window.location.search);
      var act = params.get('action');
      if (act) {
        params.delete('action');
        var qs = params.toString();
        history.replaceState(history.state, '', window.location.pathname + (qs ? '?' + qs : ''));
        if (act === 'change-password' && Tico.accountSec) {
          setTimeout(function() { Tico.accountSec.openPassword(); }, 400);
        }
      }
    } catch(e) {}

    // نظام النشاط الحقيقي (المستخدم داخل الصفحة الآن)
    if (Tico.presence && typeof Tico.presence.start === 'function') Tico.presence.start('dashboard');

    // 8. Start notifications polling
    if (typeof Tico.notificationsStart === 'function') {
      Tico.notificationsStart();
    }

    Tico.refreshIcons();
    console.log('[Tico] boot complete');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();