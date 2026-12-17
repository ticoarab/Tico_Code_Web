/**
 * 02-api.js — API wrapper + Toast + Button helpers + Char counter
 */
(function(){
  'use strict';
  
  // ============================================================
  // API wrapper
  // ============================================================
  Tico.api = async function(path, opts) {
    opts = opts || {};
    var url = Tico.const.API + path;
    var init = {
      method: opts.method || 'GET',
      credentials: 'include',
      headers: Object.assign({
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      }, opts.headers || {})
    };
    if (opts.body) init.body = JSON.stringify(opts.body);
    
    var res = await fetch(url, init);
    var data = null;
    try { data = await res.json(); } catch(e) {}
    
    if (!res.ok || (data && data.success === false)) {
      var err = new Error((data && data.message) || ('خطأ ' + res.status));
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  };
  
  // ============================================================
  // Toast
  // ============================================================
  Tico.toast = function(type, msg, duration) {
    type = type || 'info';
    duration = duration || 3000;
    
    var container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }
    
    var iconMap = {
      success: 'check-circle-2',
      error: 'x-circle',
      warning: 'alert-triangle',
      info: 'info'
    };
    
    var el = document.createElement('div');
    el.className = 'toast ' + type;
    el.innerHTML = '<i data-lucide="' + (iconMap[type] || 'info') + '"></i>' +
                   '<span>' + Tico.escapeHtml(msg) + '</span>';
    container.appendChild(el);
    Tico.refreshIcons();
    
    setTimeout(function() {
      el.classList.add('hiding');
      setTimeout(function() {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 250);
    }, duration);
  };
  
  // ============================================================
  // Button helpers
  // ============================================================
  Tico.setBtnLoading = function(btn, text) {
    if (!btn) return;
    btn.disabled = true;
    if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
    btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i>' +
                    '<span>' + Tico.escapeHtml(text || 'جاري...') + '</span>';
    Tico.refreshIcons();
  };
  
  Tico.resetBtn = function(btn, newText, newIcon) {
    if (!btn) return;
    btn.disabled = false;
    if (newText !== undefined) {
      btn.innerHTML = (newIcon ? '<i data-lucide="' + newIcon + '"></i>' : '') +
                      '<span>' + Tico.escapeHtml(newText) + '</span>';
      Tico.refreshIcons();
      delete btn.dataset.origHtml;
    } else if (btn.dataset.origHtml) {
      btn.innerHTML = btn.dataset.origHtml;
      delete btn.dataset.origHtml;
      Tico.refreshIcons();
    }
  };
  
  // ============================================================
  // Char counter
  // ============================================================
  Tico.updateCharCount = function(inputSel, countSel, max) {
    var input = Tico.$(inputSel);
    var count = Tico.$(countSel);
    if (!input || !count) return;
    var len = input.value.length;
    count.textContent = Tico.formatNumber(len) + ' / ' + Tico.formatNumber(max);
    count.classList.remove('warn', 'limit');
    if (len >= max) count.classList.add('limit');
    else if (len >= max * 0.8) count.classList.add('warn');
  };
  
  console.log('[Tico] 02-api loaded');
})();