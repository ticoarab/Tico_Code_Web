/**
 * 02-api.js — API wrapper
 */
(function(){
  'use strict';

  TicoEditor.api = async function(path, opts){
    opts = opts || {};
    var url = TicoEditor.const.API_PHP_BASE + path;
    var init = {
      method: opts.method || 'GET',
      credentials: 'include',
      headers: Object.assign({ 'Accept': 'application/json' }, opts.headers || {})
    };
    if (opts.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(opts.body);
    }
    var res = await fetch(url, init);
    var data = null;
    try { data = await res.json(); } catch(e){}
    if (!res.ok) {
      var err = new Error((data && data.message) || ('خطأ ' + res.status));
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  };

  console.log('[TicoEditor] 02-api loaded');
})();