/**
 * 12-presence.js — النشاط الحقيقي في المحرر
 * نبضة كل 30 ثانية فقط عندما يكون التبويب ظاهراً ومركَّزاً عليه.
 */
(function(){
  'use strict';
  var timer = null, lastPing = 0;

  function active() {
    return document.visibilityState === 'visible' && (typeof document.hasFocus !== 'function' || document.hasFocus());
  }
  function ping(force) {
    if (!force && !active()) return;
    var now = Date.now();
    if (!force && now - lastPing < 20000) return;
    lastPing = now;
    try {
      fetch(TicoEditor.const.API_PHP_BASE + 'presence/ping', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ page: 'editor', project: TicoEditor.state.projectIdentifier || null }),
        keepalive: true
      }).catch(function(){});
    } catch (e) {}
  }

  TicoEditor.presence = {
    start: function() {
      ping(true);
      if (timer) clearInterval(timer);
      timer = setInterval(function(){ ping(false); }, 30000);
      document.addEventListener('visibilitychange', function(){ if (active()) ping(true); });
      window.addEventListener('focus', function(){ ping(true); });
    }
  };

  // ابدأ بعد تحميل المحرر بقليل (يكون المشروع قد حُمّل)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ setTimeout(TicoEditor.presence.start, 1500); });
  else setTimeout(TicoEditor.presence.start, 1500);
})();