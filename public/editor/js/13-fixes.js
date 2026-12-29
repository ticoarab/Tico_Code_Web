/**
 * 13-fixes.js: تنزيل الملف، حماية المعاينة، نافذة الترقية، توضيح الخيارات
 */
(function(){
  'use strict';
  var T = window.TicoEditor;
  function $(id){ return document.getElementById(id); }
  function planName(){ return ({free:'المجانية',pro:'Pro',business:'Business'})[T.points.getUserPlan()] || 'المجانية'; }

  /* 1) تنزيل الملف المفتوح وحده */
  document.addEventListener('click', function(e){
    if (!e.target.closest('#fileDownloadBtn')) return;
    var name = T.state.currentFile;
    if (!name) return T.toast('اختر ملفاً أولاً', 'error');
    var content = T.editor.view ? T.editor.getContent() : (T.state.files[name] || '');
    var type = /\.css$/i.test(name) ? 'text/css' : /\.js$/i.test(name) ? 'text/javascript' : /\.html?$/i.test(name) ? 'text/html' : 'text/plain';
    var url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = name.split('/').pop();
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
  });

  /* 2) المعاينة: منع الروابط الداخلية من تحميل المحرر داخل الإطار */
  var GUARD = '<script>document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href");if(/^(https?:|mailto:|tel:|data:|blob:|javascript:)/i.test(h))return;e.preventDefault();if(h.charAt(0)==="#"&&h.length>1){var t=document.getElementById(h.slice(1));if(t)t.scrollIntoView()}});document.addEventListener("submit",function(e){if(!/^https?:/i.test(e.target.getAttribute("action")||""))e.preventDefault()});<\/script>';
  var build = T.preview.buildHTML;
  T.preview.buildHTML = function(includeConsole){
    var html = build.apply(this, arguments);
    if (!includeConsole) return html;
    var head = /<head[^>]*>/i;
    return head.test(html) ? html.replace(head, function(m){ return m + GUARD; }) : html.replace(/^(\s*<!doctype[^>]*>)?/i, function(m){ return m + GUARD; });
  };

  /* إعادة إنشاء الإطار تعالج بقاءه أبيض بعد الإخفاء أو تغيير حجم الجهاز */
  var timer = 0;
  function redraw(){
    clearTimeout(timer);
    timer = setTimeout(function(){
      var old = $('previewFrame');
      if (!old || !old.parentNode.offsetWidth) return;
      var frame = old.cloneNode(false);
      frame.removeAttribute('srcdoc');
      old.parentNode.replaceChild(frame, old);
      T.preview.applyDeviceSize();
      frame.srcdoc = T.preview.buildHTML(true);
    }, 250);
  }
  function watchPreview(){
    var box = $('previewFrameWrapper');
    var hidden = !box.offsetWidth;
    if (window.ResizeObserver) new ResizeObserver(function(){
      var now = !box.offsetWidth || !box.offsetHeight;
      if (hidden && !now) redraw();
      hidden = now;
    }).observe(box);
    var width = window.innerWidth;
    window.addEventListener('resize', function(){
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      var section = $('previewSection');
      if (width > 900 && !$('editorWrapper').classList.contains('editor-fullscreen-mode')) section.style.display = '';
      redraw();
    });
  }

  /* 3) نافذة الترقية للميزات المدفوعة */
  function showUpgrade(){
    var box = $('upgradeOverlay');
    if (!box) {
      box = document.createElement('div');
      box.className = 'modal-overlay';
      box.id = 'upgradeOverlay';
      box.style.zIndex = '10000';
      box.innerHTML = '<div class="modal-container" style="max-width:440px" role="dialog" aria-modal="true">' +
        '<div class="modal-header"><h3><i data-lucide="crown"></i> تحتاج إلى خطة Pro</h3><button class="modal-close" aria-label="إغلاق"><i data-lucide="x"></i></button></div>' +
        '<div class="modal-body"><p>خطتك الحالية لا تشمل هذه الميزة. تحتاج إلى اشتراك Pro على الأقل لاستخدامها. تشمل خطة Pro:</p>' +
        '<ul style="padding-inline-start:24px;margin:12px 0"><li>تشغيل التطبيق بدون إنترنت</li><li>إزالة علامة Tico Code</li><li>100 مشروع</li><li>20 نقطة بناء أسبوعياً، وتجمع حتى 60</li><li>بدون إعلانات</li><li>توقيع تلقائي للتطبيق</li></ul>' +
        '<a class="btn btn-primary" style="width:100%;text-decoration:none" href="/dashboard/subscription" target="_blank" rel="noopener">إدارة الاشتراك</a></div></div>';
      document.body.appendChild(box);
      box.querySelector('.modal-close').addEventListener('click', function(){ T.modal.close('upgradeOverlay'); });
    }
    T.modal.open('upgradeOverlay');
  }
  document.addEventListener('click', function(e){
    var card = e.target.closest('.feature-card.locked');
    if (!card) return;
    e.preventDefault();
    showUpgrade();
  }, true);

  /* 4) ماذا يحدث عند تفعيل كل خيار */
  function explain(id, on, off){
    var card = $(id), input = card && card.querySelector('input');
    if (!input) return;
    var small = card.querySelector('small');
    if (small) small.hidden = true;
    var p = document.createElement('p');
    p.className = 'feature-effect';
    card.appendChild(p);
    function draw(){ p.textContent = 'عند التفعيل: ' + on + ' عند تركه معطلاً: ' + off; }
    draw();
  }

  /* 5) اسم الخطة في عناوين النوافذ الحالية */
  function tagTitle(overlayId){
    var box = $(overlayId), title = box && box.querySelector('h3');
    if (!title) return;
    new MutationObserver(function(){
      if (!box.classList.contains('open')) return;
      var tag = title.querySelector('.plan-note');
      if (!tag) { tag = document.createElement('span'); tag.className = 'plan-note'; title.appendChild(tag); }
      tag.textContent = ' في خطة (' + planName() + ')';
    }).observe(box, { attributes: true, attributeFilter: ['class'] });
  }

  function init(){
    watchPreview();
    explain('featOfflineCard', 'يعمل تطبيقك بدون اتصال على الأجهزة.', 'يحتاج التطبيق إلى الإنترنت ليفتح، ومن يفتحه دون اتصال تظهر له رسالة بأن الإنترنت غير متوفر.');
    explain('featWatermarkCard', 'تظهر علامة Tico Code صغيرة في زاوية شاشة تطبيقك.', 'يظهر تطبيقك بدون العلامة (خطة Pro أو Business).');
    ['buildConfirmOverlay', 'noPointsOverlay', 'pointsModal'].forEach(tagTitle);
    window.addEventListener('storage', function(e){ if (e.key === 'theme') T.theme.apply(e.newValue || 'system'); });
    window.addEventListener('pageshow', function(){ T.theme.apply(T.theme.getStored() || 'system'); });
    var tries = 0, wait = setInterval(function(){
      if (document.querySelector('#codeMirrorContainer .cm-editor') || ++tries > 60) {
        clearInterval(wait);
        document.documentElement.classList.add('ready');
      }
    }, 100);
  }
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
