/**
 * 03-theme.js — Theme management (light/dark/system)
 */
(function(){
  'use strict';

  var KEY = 'theme';

  TicoEditor.theme = {
    getSystem: function(){
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    },
    getStored: function(){
      try { return localStorage.getItem(KEY); } catch(e){ return null; }
    },
    getCurrent: function(){
      return document.documentElement.getAttribute('data-theme') || TicoEditor.theme.getSystem();
    },
    apply: function(theme){
      var resolved = theme === 'system' ? TicoEditor.theme.getSystem() : theme;
      document.documentElement.setAttribute('data-theme', resolved);
      if (typeof TicoEditor.editor !== 'undefined' && TicoEditor.editor.refreshTheme) {
        try { TicoEditor.editor.refreshTheme(); } catch(e){}
      }
    },
    set: function(theme){
      if (theme === 'system') {
        try { localStorage.removeItem(KEY); } catch(e){}
      } else {
        try { localStorage.setItem(KEY, theme); } catch(e){}
      }
      TicoEditor.theme.apply(theme);
    },
    init: function(){
      var stored = TicoEditor.theme.getStored();
      TicoEditor.theme.apply(stored || 'system');
      try {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function(){
          if (!TicoEditor.theme.getStored()) TicoEditor.theme.apply('system');
        });
      } catch(e){}
    }
  };

  console.log('[TicoEditor] 03-theme loaded');
})();