/**
 * 05-session.js — Session + Admin + Ban check
 */
(function(){
  'use strict';
  
  Tico.loadSession = async function() {
    try {
      var data = await Tico.api('check-session');
      if (!data || !data.loggedIn || !data.user) {
        window.location.replace('/login?redirect=' + encodeURIComponent('/dashboard'));
        return false;
      }
      
      Tico.state.user = data.user;
      Tico.state.plan = String(data.user.plan || 'free').toLowerCase();
      if (!Tico.const.PLAN_LIMITS[Tico.state.plan]) Tico.state.plan = 'free';
      
      if (data.subscription) Tico.state.subscription = data.subscription;
      if (data.preferences) Tico.state.preferences = data.preferences;
      
      try {
        localStorage.setItem('user', JSON.stringify(data.user));
        localStorage.setItem('tico_cached_plan', Tico.state.plan);
      } catch(e) {}
      
      document.documentElement.setAttribute('data-plan', Tico.state.plan);
      
      // Check ban
      try {
        var banData = await Tico.api('check-active-ban');
        if (banData && banData.banned === true) {
          try { await Tico.api('logout', { method: 'POST' }); } catch(e) {}
          try { localStorage.clear(); } catch(e) {}
          window.location.replace('/login?banned=1');
          return false;
        }
      } catch(e) {}
      
      Tico.updateUserUI();
      return true;
    } catch(e) {
      console.error('loadSession:', e);
      window.location.replace('/login?redirect=' + encodeURIComponent('/dashboard'));
      return false;
    }
  };
  
  Tico.checkAdmin = async function() {
    try {
      var data = await Tico.api('admin/check');
      Tico.state.isAdmin = !!(data && data.is_admin);
    } catch(e) {
      Tico.state.isAdmin = false;
    }
    var g = document.getElementById('adminNavGroup');
    if (g) g.style.display = Tico.state.isAdmin ? 'block' : 'none';
  };
  
  Tico.updateUserUI = function() {
    var u = Tico.state.user;
    if (!u) return;
    
    var name = u.username || 'مستخدم';
    var initial = name.charAt(0).toUpperCase();
    
    var avatar = document.getElementById('userAvatar');
    if (avatar) avatar.textContent = initial;
    
    var un = document.getElementById('userName');
    if (un) un.textContent = name;
    
    // Plan badge
    var plan = (Tico.state.plan || 'free').toLowerCase();
    var planLabel = plan === 'pro' ? 'Pro' : plan === 'business' ? 'Business' : 'Free';
    var badge = document.getElementById('userPlanBadge');
    if (badge) {
      badge.textContent = planLabel;
      badge.className = 'user-chip-plan ' + plan;
    }
    
    var hn = document.getElementById('heroName');
    if (hn) hn.textContent = name;
  };
  
  console.log('[Tico] 05-session loaded');
})();