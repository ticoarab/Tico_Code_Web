/* 13-fixes.js: التنزيل، المعاينة، الترقية، تكلفة الخطة */
(function(){
  'use strict';
  var T = window.TicoEditor, P = T.preview;
  function $(id){ return document.getElementById(id); }

  /* تنزيل الملف المفتوح */
  document.addEventListener('click', function(e){
    if (!e.target.closest('#fileDownloadBtn')) return;
    var name = T.state.currentFile;
    if (!name) return;
    var text = T.editor.view ? T.editor.getContent() : (T.state.files[name] || '');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 1000);
  });

  /* منع روابط ونماذج المشروع من فتح واجهة المحرر داخل المعاينة */
  var guard = '<script>document.addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a||e.defaultPrevented)return;' +
    'var h=a.getAttribute("href");if(/^(mailto:|tel:|javascript:)/i.test(h))return;if(/^https?:/i.test(h)){a.target="_blank";a.rel="noopener";return}' +
    'e.preventDefault();if(h.charAt(0)==="#"&&h.length>1){var t=document.getElementById(h.slice(1));if(t)t.scrollIntoView()}});' +
    'document.addEventListener("submit",function(e){if(!e.defaultPrevented)e.preventDefault()});<\/script>';
  var build = P.buildHTML;
  P.buildHTML = function(c){ return build.call(P, c) + guard; };

  /* إطار جديد في كل تحديث حتى لا تبقى المعاينة بيضاء */
  P.updatePreview = function(){
    if (T.state.currentFile && T.editor.view) T.state.files[T.state.currentFile] = T.editor.getContent();
    var old = $('previewFrame');
    if (!old) return;
    var frame = old.cloneNode(false), loads = 0;
    frame.addEventListener('load', function(){ if (++loads > 1) P.updatePreview(); });
    frame.srcdoc = P.buildHTML(true);
    old.replaceWith(frame);
  };
  P.reloadFully = function(){ P.clearConsole(); P.updatePreview(); };

  var wrap = $('previewFrameWrapper'), hidden = true, wasMobile = window.innerWidth <= 900;
  if (wrap && window.ResizeObserver) new ResizeObserver(function(){
    var nowHidden = !wrap.offsetWidth || !wrap.offsetHeight, mobile = window.innerWidth <= 900;
    if (!nowHidden && (hidden || mobile !== wasMobile)) P.updatePreview();
    hidden = nowHidden; wasMobile = mobile;
  }).observe(wrap);
  window.addEventListener('resize', function(){
    var mobile = window.innerWidth <= 900;
    if (mobile !== wasMobile) { wasMobile = mobile; setTimeout(P.updatePreview, 350); }
  });

  /* توحيد الوضع مع لوحة التحكم */
  window.addEventListener('storage', function(e){ if (e.key === 'theme') T.theme.apply(e.newValue || 'system'); });

  /* تكلفة العمليات حسب الخطة الحالية */
  function planNote(){
    var p = T.points, plan = p.getUserPlan();
    var label = plan === 'business' ? 'Business' : plan === 'pro' ? 'Pro' : 'المجانية';
    function cost(t){ if (p.isUnlimited()) return 'بدون نقاط'; var c = p.getBaseCost(t); return c ? c + ' نقطة' : 'مجاناً'; }
    return '<strong>كم تكلف كل عملية في خطتك: ' + label + '</strong><table>' +
      [['بناء تطبيق APK','apk'],['بناء برنامج EXE','exe'],['تصدير HTML','html']].map(function(r){
        return '<tr><td>' + r[0] + '</td><td>' + cost(r[1]) + '</td></tr>'; }).join('') + '</table>';
  }
  function addNote(body){
    if (!body || !T.points) return;
    var note = body.querySelector(':scope > .plan-note');
    if (!note) { note = document.createElement('div'); note.className = 'plan-note'; body.prepend(note); }
    note.innerHTML = planNote();
  }
  var open = T.modal.open;
  T.modal.open = function(id){
    open.call(T.modal, id);
    if (['exportModal','buildConfirmOverlay','noPointsOverlay','pointsModal'].indexOf(id) !== -1) {
      var m = $(id); if (m) addNote(m.querySelector('.modal-body, .build-body'));
    }
  };
  if (T.points && T.points.renderModal) {
    var render = T.points.renderModal;
    T.points.renderModal = function(){ render.apply(this, arguments); addNote($('pointsModalBody')); };
  }

  /* نافذة الترقية عند اختيار ميزة مدفوعة */
  var dlg = document.createElement('dialog');
  dlg.id = 'upgradeDialog';
  dlg.innerHTML = '<h3>هذه الميزة تحتاج خطة Pro على الأقل</h3><p>خطتك الحالية لا تشمل هذه الميزة. مع Pro تحصل على:</p>' +
    '<ul><li>تشغيل التطبيق بدون إنترنت</li><li>إزالة علامة Tico Code</li><li>20 نقطة بناء كل أسبوع، وتجمع حتى 60</li><li>100 مشروع</li><li>بدون إعلانات</li></ul>' +
    '<a class="btn btn-primary" href="/dashboard/subscription" target="_blank" rel="noopener">إدارة الاشتراك</a><button type="button" class="btn btn-secondary">إغلاق</button>';
  document.body.appendChild(dlg);
  dlg.querySelector('button').onclick = function(){ dlg.close(); };
  dlg.addEventListener('keydown', function(e){ e.stopPropagation(); });
  document.addEventListener('click', function(e){
    if (!e.target.closest('.feature-card.locked') || e.target.closest('.feature-lock a')) return;
    e.preventDefault(); dlg.showModal();
  }, true);

  /* إخفاء Skeleton بعد جاهزية المحرر */
  var tries = 0, timer = setInterval(function(){
    if (document.querySelector('#codeMirrorContainer .cm-editor') || ++tries > 80) {
      clearInterval(timer); document.documentElement.classList.add('ready');
    }
  }, 100);
})();
