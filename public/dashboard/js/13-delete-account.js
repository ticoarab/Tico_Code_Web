/**
 * 13-delete-account.js — Delete Account Wizard (3 خطوات)
 *
 * التغييرات في هذه النسخة:
 *  - ✅ إزالة زر "إلغاء" من الفوتر (X فقط للإغلاق)
 *  - ✅ إزالة "تخطي ومتابعة" من الخطوة 2 (تحميل المشاريع إلزامي)
 *  - ✅ إصلاح "الفريز": لا re-render عند اختيار السبب — تحديث class/visibility فقط
 *  - ✅ زر التالي في الفوتر فقط (بدون footer مزدحم)
 */
(function(){
  'use strict';

  var JSZIP_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
  var jszipLoading = null;

  function loadJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    if (jszipLoading) return jszipLoading;
    jszipLoading = new Promise(function(resolve, reject) {
      var s = document.createElement('script');
      s.src = JSZIP_CDN;
      s.onload = function(){ window.JSZip ? resolve(window.JSZip) : reject(new Error('JSZip')); };
      s.onerror = function(){ jszipLoading = null; reject(new Error('JSZip CDN')); };
      document.head.appendChild(s);
    });
    return jszipLoading;
  }

  var REASONS = [
    { id: 'no_longer_needed',    label: 'لم أعد بحاجة للمنصة' },
    { id: 'too_expensive',       label: 'الأسعار مرتفعة' },
    { id: 'free_not_enough',     label: 'الخطة المجانية غير كافية' },
    { id: 'tech_issues',         label: 'مشاكل تقنية متكررة' },
    { id: 'better_alternative',  label: 'وجدت بديلاً أفضل' },
    { id: 'privacy_concerns',    label: 'مخاوف حول الخصوصية' },
    { id: 'ux_not_satisfied',    label: 'تجربة المستخدم غير مرضية' },
    { id: 'missing_features',    label: 'تنقص ميزات أحتاجها' },
    { id: 'moved_to_another',    label: 'انتقلت إلى منصة أخرى' },
    { id: 'personal_reason',     label: 'سبب شخصي' },
    { id: 'other',               label: 'سبب آخر' }
  ];

  var Wizard = {
    step: 1,
    reason: '',
    reasonOther: '',
    acceptedTerms: false,
    projects: [],
    selectedIds: [],
    exportDone: false,
    downloading: false,
    plan: 'free',
    reset: function() {
      this.step = 1;
      this.reason = '';
      this.reasonOther = '';
      this.acceptedTerms = false;
      this.projects = [];
      this.selectedIds = [];
      this.exportDone = false;
      this.downloading = false;
      this.plan = (Tico.state.plan || 'free').toLowerCase();
    }
  };

  var OVERLAY_ID = 'dwOverlay';
  var STYLE_ID = 'dwStyles';

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var css = [
      '#dwOverlay{position:fixed;inset:0;z-index:95000;background:rgba(10,22,40,0.7);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:none;align-items:center;justify-content:center;padding:16px;overflow-y:auto}',
      '#dwOverlay.show{display:flex}',
      '.dw-panel{background:var(--panel-bg);border:1px solid var(--panel-border);border-radius:20px;width:100%;max-width:620px;max-height:calc(100dvh - 32px);display:flex;flex-direction:column;overflow:hidden;box-shadow:0 32px 80px rgba(11,59,92,0.32);animation:dwIn 0.28s cubic-bezier(0.22,1,0.36,1)}',
      '@keyframes dwIn{from{opacity:0;transform:translateY(16px) scale(0.97)}to{opacity:1;transform:translateY(0) scale(1)}}',
      '.dw-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 22px;border-bottom:1px solid var(--panel-border);background:var(--panel-bg-soft);flex-shrink:0}',
      '.dw-head h3{font-size:1.05rem;font-weight:900;color:var(--text-dark);display:flex;align-items:center;gap:10px;margin:0}',
      '.dw-head h3 [data-lucide]{width:20px;height:20px;color:var(--danger)}',
      '.dw-close{width:36px;height:36px;border-radius:50%;background:var(--panel-bg);border:1.5px solid var(--panel-border);color:var(--text-muted);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;flex-shrink:0;transition:all .15s}',
      '.dw-close:hover{background:var(--danger-soft);color:var(--danger);border-color:var(--danger)}',
      '.dw-close [data-lucide]{width:16px;height:16px}',
      '.dw-stepper{display:flex;gap:6px;padding:14px 22px;border-bottom:1px solid var(--panel-border);background:var(--panel-bg);flex-shrink:0}',
      '.dw-dot{flex:1;height:6px;border-radius:4px;background:var(--panel-border-strong);transition:background .3s ease}',
      '.dw-dot.active{background:linear-gradient(90deg,var(--secondary),var(--primary))}',
      '.dw-dot.done{background:var(--accent)}',
      '.dw-body{padding:22px;overflow-y:auto;flex:1 1 auto;min-height:0}',
      '.dw-body::-webkit-scrollbar{width:6px}',
      '.dw-body::-webkit-scrollbar-thumb{background:var(--panel-border-strong);border-radius:10px}',
      '.dw-body h4{font-size:1.02rem;font-weight:900;color:var(--text-dark);margin:0 0 14px;display:flex;align-items:center;gap:8px}',
      '.dw-body h4 [data-lucide]{width:18px;height:18px;color:var(--secondary)}',
      '.dw-warn{background:linear-gradient(135deg,rgba(231,76,60,0.10),rgba(231,76,60,0.04));border:1.5px solid rgba(231,76,60,0.30);border-right:4px solid var(--danger);border-radius:12px;padding:14px 16px;margin-bottom:16px}',
      '.dw-warn-title{font-weight:900;color:var(--danger);font-size:0.95rem;display:flex;align-items:center;gap:6px;margin-bottom:10px}',
      '.dw-warn-title [data-lucide]{width:16px;height:16px}',
      '.dw-warn ul{list-style:none;padding:0;margin:0}',
      '.dw-warn li{position:relative;padding-right:22px;margin-bottom:6px;font-size:0.86rem;line-height:1.65;color:var(--text-dark)}',
      '.dw-warn li::before{content:"✕";position:absolute;right:4px;top:0;color:var(--danger);font-weight:900}',
      '.dw-warn li:last-child{margin-bottom:0}',
      '.dw-field{margin-bottom:14px}',
      '.dw-field label{display:block;font-size:0.86rem;font-weight:800;color:var(--text-dark);margin-bottom:6px}',
      '.dw-field label .req{color:var(--danger)}',
      '.dw-field input[type="text"],.dw-field input[type="password"],.dw-field textarea{width:100%;padding:11px 14px;border:1.5px solid var(--panel-border);border-radius:11px;background:var(--panel-bg-soft);color:var(--text-dark);font-family:var(--font);font-size:16px;outline:none;transition:border-color .15s}',
      '.dw-field input:focus,.dw-field textarea:focus{border-color:var(--secondary)}',
      '.dw-reasons{display:flex;flex-direction:column;gap:8px}',
      '.dw-reason{display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:10px;border:1.5px solid var(--panel-border);background:var(--panel-bg-soft);cursor:pointer;font-size:0.88rem;font-weight:600;color:var(--text-dark);transition:all .15s}',
      '.dw-reason:hover{border-color:var(--secondary)}',
      '.dw-reason.selected{border-color:var(--danger);background:rgba(231,76,60,0.06)}',
      '.dw-reason input[type="radio"]{width:16px;height:16px;accent-color:var(--danger);flex-shrink:0;cursor:pointer}',
      '.dw-reason span{flex:1}',
      '.dw-checkbox{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border-radius:10px;border:1.5px solid var(--panel-border);background:var(--panel-bg-soft);cursor:pointer;font-size:0.86rem;font-weight:600;color:var(--text-dark);line-height:1.55;transition:all .15s}',
      '.dw-checkbox.checked{border-color:var(--accent);background:var(--accent-soft)}',
      '.dw-checkbox input[type="checkbox"]{width:18px;height:18px;margin-top:2px;accent-color:var(--accent);flex-shrink:0;cursor:pointer}',
      '.dw-projects-list{max-height:220px;overflow-y:auto;border:1.5px solid var(--panel-border);border-radius:10px;background:var(--panel-bg-soft);padding:6px}',
      '.dw-project-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:600;color:var(--text-dark)}',
      '.dw-project-item:hover{background:var(--panel-bg)}',
      '.dw-project-item input[type="checkbox"]{width:16px;height:16px;accent-color:var(--secondary);flex-shrink:0}',
      '.dw-projects-actions{display:flex;gap:8px;margin-bottom:8px;flex-wrap:wrap}',
      '.dw-mini-btn{padding:5px 12px;border-radius:8px;background:var(--panel-bg);border:1px solid var(--panel-border);color:var(--text-dark);font-family:var(--font);font-size:0.78rem;font-weight:700;cursor:pointer}',
      '.dw-mini-btn:hover{border-color:var(--secondary);color:var(--secondary-dark)}',
      '.dw-footer{display:flex;gap:10px;padding:14px 22px;border-top:1px solid var(--panel-border);background:var(--panel-bg-soft);flex-shrink:0}',
      '.dw-footer .btn{flex:1;justify-content:center}',
      '.dw-info{background:rgba(0,168,204,0.08);border:1px solid rgba(0,168,204,0.25);border-right:3px solid var(--secondary);border-radius:10px;padding:12px 14px;font-size:0.84rem;line-height:1.65;color:var(--text-dark);margin-bottom:14px}',
      '.dw-info strong{color:var(--primary)}',
      'html[data-theme="dark"] .dw-info strong{color:var(--secondary)}',
      '.dw-status{display:flex;align-items:center;gap:8px;padding:10px 14px;margin-top:10px;border-radius:10px;font-size:0.84rem;font-weight:700}',
      '.dw-status.success{background:var(--accent-soft);color:var(--accent-dark)}',
      '.dw-status.error{background:var(--danger-soft);color:var(--danger)}',
      '.dw-status.loading{background:var(--warning-soft);color:var(--warning-dark)}',
      '.dw-status [data-lucide]{width:15px;height:15px;flex-shrink:0}',
      '.dw-status.loading [data-lucide]{animation:dwSpin 1s linear infinite}',
      '@keyframes dwSpin{to{transform:rotate(360deg)}}',
      '.dw-final-warn{background:linear-gradient(135deg,rgba(231,76,60,0.14),rgba(231,76,60,0.05));border:2px solid rgba(231,76,60,0.40);border-radius:12px;padding:18px 16px;text-align:center;margin-bottom:16px}',
      '.dw-final-icon{width:56px;height:56px;border-radius:50%;background:var(--danger-soft);color:var(--danger);display:inline-flex;align-items:center;justify-content:center;margin-bottom:10px}',
      '.dw-final-icon [data-lucide]{width:28px;height:28px}',
      '.dw-final-warn h4{font-size:1rem;font-weight:900;color:var(--danger);margin:0 0 6px}',
      '.dw-final-warn p{font-size:0.85rem;color:var(--text-dark);margin:0;line-height:1.7}',
      '@media (max-width:560px){.dw-panel{border-radius:16px}.dw-head{padding:14px 16px}.dw-body{padding:16px}.dw-footer{padding:12px 16px}}'
    ].join('\n');
    var s = document.createElement('style');
    s.id = STYLE_ID;
    s.textContent = css;
    document.head.appendChild(s);
  }

  function ensureOverlay() {
    injectStyles();
    var el = document.getElementById(OVERLAY_ID);
    if (el) { el.innerHTML = ''; return el; }
    el = document.createElement('div');
    el.id = OVERLAY_ID;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    document.body.appendChild(el);
    el.addEventListener('click', function(e){ if (e.target === el) e.stopPropagation(); });
    return el;
  }

  function closeWizard() {
    var el = document.getElementById(OVERLAY_ID);
    if (el) { el.classList.remove('show'); el.innerHTML = ''; }
    document.body.classList.remove('modal-open');
    Wizard.reset();
  }

  function esc(s) {
    if (s == null) return '';
    var d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  }

  function fmtNum(n) { return Tico.formatNumber(n); }

  function stepper(n) {
    var html = '<div class="dw-stepper">';
    for (var i = 1; i <= 3; i++) {
      var c = 'dw-dot';
      if (i < n) c += ' done';
      else if (i === n) c += ' active';
      html += '<div class="' + c + '"></div>';
    }
    return html + '</div>';
  }

  function icon() {
    if (window.lucide && window.lucide.createIcons) {
      try { window.lucide.createIcons(); } catch(e){}
    }
  }

  // ==================== STEP 1 ====================
  function renderStep1(overlay) {
    Wizard.step = 1;
    var isPaid = (Wizard.plan === 'pro' || Wizard.plan === 'business');

    var reasonsHtml = REASONS.map(function(r){
      return '<label class="dw-reason' + (Wizard.reason === r.id ? ' selected' : '') + '" data-reason="' + r.id + '">' +
        '<input type="radio" name="dwReason" value="' + r.id + '"' + (Wizard.reason === r.id ? ' checked' : '') + ' />' +
        '<span>' + esc(r.label) + '</span>' +
      '</label>';
    }).join('');

    overlay.innerHTML =
      '<div class="dw-panel">' +
        '<div class="dw-head">' +
          '<h3><i data-lucide="user-x"></i> حذف الحساب</h3>' +
          '<button type="button" class="dw-close" data-dw-close aria-label="إغلاق"><i data-lucide="x"></i></button>' +
        '</div>' +
        stepper(1) +
        '<div class="dw-body">' +
          '<div class="dw-warn">' +
            '<div class="dw-warn-title"><i data-lucide="alert-triangle"></i> تحذيرات مهمة قبل المتابعة</div>' +
            '<ul>' +
              '<li>سيتم حذف <strong>جميع مشاريعك وملفاتك</strong> نهائياً</li>' +
              '<li>سيصبح <strong>اسم المستخدم</strong> متاحاً للجميع</li>' +
              '<li>سيصبح <strong>البريد الإلكتروني</strong> متاحاً للجميع</li>' +
              (isPaid ? '<li>سيتم <strong>إلغاء اشتراكك</strong> في ' + esc(Wizard.plan.toUpperCase()) + ' بدون استرداد</li>' : '') +
              '<li>لا يمكن التراجع عن هذا الإجراء</li>' +
            '</ul>' +
          '</div>' +
          '<h4><i data-lucide="message-square"></i> لماذا تحذف حسابك؟</h4>' +
          '<div class="dw-reasons">' + reasonsHtml + '</div>' +
          '<div class="dw-field" id="dwOtherWrap" style="margin-top:12px;' + (Wizard.reason === 'other' ? '' : 'display:none;') + '">' +
            '<label for="dwReasonOther">سبب آخر <span class="req">*</span></label>' +
            '<textarea id="dwReasonOther" rows="2" maxlength="300" placeholder="اكتب سبباً قصيراً...">' + esc(Wizard.reasonOther) + '</textarea>' +
          '</div>' +
          '<div class="dw-field" style="margin-top:16px;">' +
            '<label class="dw-checkbox' + (Wizard.acceptedTerms ? ' checked' : '') + '" id="dwTermsWrap">' +
              '<input type="checkbox" id="dwAcceptTerms"' + (Wizard.acceptedTerms ? ' checked' : '') + ' />' +
              '<span>أُقر بأنني قرأت جميع التحذيرات أعلاه، وأوافق على حذف حسابي وكل بياناتي نهائياً.</span>' +
            '</label>' +
          '</div>' +
        '</div>' +
        '<div class="dw-footer">' +
          '<button type="button" class="btn btn-danger" id="dwStep1Next" disabled><i data-lucide="arrow-left"></i> التالي</button>' +
        '</div>' +
      '</div>';

    icon();

    // Reason click — NO re-render (this was causing the freeze)
    overlay.querySelectorAll('.dw-reason').forEach(function(label){
      label.addEventListener('click', function(e){
        e.preventDefault();
        var val = this.getAttribute('data-reason');
        Wizard.reason = val;

        overlay.querySelectorAll('.dw-reason').forEach(function(l){
          var isSel = l.getAttribute('data-reason') === val;
          l.classList.toggle('selected', isSel);
          var inp = l.querySelector('input[type="radio"]');
          if (inp) inp.checked = isSel;
        });

        var otherWrap = overlay.querySelector('#dwOtherWrap');
        if (otherWrap) {
          if (val === 'other') {
            otherWrap.style.display = '';
            setTimeout(function(){ var o = overlay.querySelector('#dwReasonOther'); if (o) o.focus(); }, 50);
          } else {
            otherWrap.style.display = 'none';
            Wizard.reasonOther = '';
          }
        }
        updateStep1Next(overlay);
      });
    });

    var otherInput = overlay.querySelector('#dwReasonOther');
    if (otherInput) {
      otherInput.addEventListener('input', function(){
        Wizard.reasonOther = this.value;
        updateStep1Next(overlay);
      });
    }

    var termsCheck = overlay.querySelector('#dwAcceptTerms');
    var termsWrap = overlay.querySelector('#dwTermsWrap');
    if (termsCheck && termsWrap) {
      termsCheck.addEventListener('change', function(){
        Wizard.acceptedTerms = this.checked;
        termsWrap.classList.toggle('checked', this.checked);
        updateStep1Next(overlay);
      });
    }

    var nextBtn = overlay.querySelector('#dwStep1Next');
    if (nextBtn) {
      nextBtn.addEventListener('click', function(){
        if (this.disabled) return;
        renderStep2(overlay);
      });
    }

    updateStep1Next(overlay);
  }

  function updateStep1Next(overlay) {
    var btn = overlay.querySelector('#dwStep1Next');
    if (!btn) return;
    var ok = Wizard.acceptedTerms && Wizard.reason && (Wizard.reason !== 'other' || Wizard.reasonOther.trim() !== '');
    btn.disabled = !ok;
  }

  // ==================== STEP 2 ====================
  async function renderStep2(overlay) {
    Wizard.step = 2;
    var isPaid = (Wizard.plan === 'pro' || Wizard.plan === 'business');

    overlay.innerHTML =
      '<div class="dw-panel">' +
        '<div class="dw-head">' +
          '<h3><i data-lucide="user-x"></i> حذف الحساب</h3>' +
          '<button type="button" class="dw-close" data-dw-close aria-label="إغلاق"><i data-lucide="x"></i></button>' +
        '</div>' +
        stepper(2) +
        '<div class="dw-body" style="text-align:center;padding:40px 20px;">' +
          '<div class="spinner" style="width:32px;height:32px;border:3px solid var(--panel-border);border-top-color:var(--secondary);border-radius:50%;animation:dwSpin 0.8s linear infinite;margin:0 auto 14px;"></div>' +
          '<p style="color:var(--text-muted);font-size:0.88rem;font-weight:600;">جاري تحميل قائمة مشاريعك...</p>' +
        '</div>' +
      '</div>';
    icon();

    try {
      var data = await Tico.api('get-projects');
      Wizard.projects = (data && data.projects) || [];
      Wizard.selectedIds = Wizard.projects.map(function(p){ return p.id; });
    } catch(e) {
      console.error('load projects:', e);
      Wizard.projects = [];
    }

    var hasProjects = Wizard.projects.length > 0;

    var subscriptionWarning = '';
    if (isPaid) {
      subscriptionWarning =
        '<div class="dw-warn" style="background:linear-gradient(135deg,rgba(255,183,3,0.10),rgba(255,183,3,0.04));border-color:rgba(255,183,3,0.30);border-right-color:var(--warning);">' +
          '<div class="dw-warn-title" style="color:var(--warning-dark);">' +
            '<i data-lucide="alert-triangle"></i> اشتراكك النشط سيُلغى' +
          '</div>' +
          '<p style="font-size:0.86rem;line-height:1.65;margin:0;color:var(--text-dark);">' +
            'لديك اشتراك <strong>' + esc(Wizard.plan.toUpperCase()) + '</strong> نشط. عند إتمام الحذف في الخطوة التالية، سيُلغى اشتراكك نهائياً <strong>بدون استرداد أي مبالغ</strong>.' +
          '</p>' +
        '</div>';
    }

    var exportSection = '';
    if (hasProjects) {
      var items = Wizard.projects.map(function(p){
        var checked = Wizard.selectedIds.indexOf(p.id) !== -1;
        return '<label class="dw-project-item">' +
          '<input type="checkbox" data-project-id="' + p.id + '"' + (checked ? ' checked' : '') + ' />' +
          '<i data-lucide="folder" style="width:14px;height:14px;color:var(--secondary);"></i>' +
          '<span>' + esc(p.project_name) + '</span>' +
        '</label>';
      }).join('');

      exportSection =
        '<h4><i data-lucide="download"></i> تصدير مشاريعك (إلزامي)</h4>' +
        '<div class="dw-info"><strong>نصيحة:</strong> حمّل نسخة احتياطية قبل الحذف. الملف سيكون <strong>ZIP</strong> يحتوي على مجلد لكل مشروع مع كل ملفاته.</div>' +
        '<div class="dw-field">' +
          '<label>المشاريع المطلوب تصديرها <span class="req">*</span></label>' +
          '<div class="dw-projects-actions">' +
            '<button type="button" class="dw-mini-btn" data-dw-select="all">تحديد الكل</button>' +
            '<button type="button" class="dw-mini-btn" data-dw-select="none">إلغاء التحديد</button>' +
            '<button type="button" class="dw-mini-btn" data-dw-select="invert">عكس التحديد</button>' +
          '</div>' +
          '<div class="dw-projects-list">' + items + '</div>' +
          '<div style="font-size:0.76rem;color:var(--text-muted);font-weight:600;margin-top:6px;" id="dwSelCount">' + fmtNum(Wizard.selectedIds.length) + ' من ' + fmtNum(Wizard.projects.length) + ' مشروع محدد</div>' +
        '</div>' +
        '<button type="button" class="btn btn-primary" id="dwDownloadBtn" style="width:100%;margin-top:4px;"><i data-lucide="download"></i> تحميل المشاريع المحددة كـ ZIP</button>' +
        '<div id="dwDownloadStatus"></div>';
    } else {
      exportSection =
        '<div class="dw-info" style="text-align:center;"><strong>لا توجد مشاريع لتصديرها.</strong><br>الحساب فارغ — يمكنك المتابعة مباشرة للحذف.</div>';
    }

    overlay.innerHTML =
      '<div class="dw-panel">' +
        '<div class="dw-head">' +
          '<h3><i data-lucide="user-x"></i> حذف الحساب</h3>' +
          '<button type="button" class="dw-close" data-dw-close aria-label="إغلاق"><i data-lucide="x"></i></button>' +
        '</div>' +
        stepper(2) +
        '<div class="dw-body">' +
          subscriptionWarning +
          exportSection +
        '</div>' +
        '<div class="dw-footer">' +
          '<button type="button" class="btn btn-secondary" id="dwStep2Back"><i data-lucide="arrow-right"></i> رجوع</button>' +
          '<button type="button" class="btn btn-danger" id="dwStep2Next"' +
            (hasProjects && !Wizard.exportDone ? ' disabled title="يجب تحميل المشاريع أولاً"' : '') + '>' +
            '<i data-lucide="arrow-left"></i> متابعة للحذف' +
          '</button>' +
        '</div>' +
      '</div>';

    icon();

    overlay.querySelectorAll('[data-project-id]').forEach(function(cb){
      cb.addEventListener('change', function(){
        var id = parseInt(this.getAttribute('data-project-id'), 10);
        if (this.checked) {
          if (Wizard.selectedIds.indexOf(id) === -1) Wizard.selectedIds.push(id);
        } else {
          Wizard.selectedIds = Wizard.selectedIds.filter(function(x){ return x !== id; });
        }
        updateSelCount(overlay);
      });
    });

    overlay.querySelectorAll('[data-dw-select]').forEach(function(btn){
      btn.addEventListener('click', function(){
        var mode = this.getAttribute('data-dw-select');
        if (mode === 'all') Wizard.selectedIds = Wizard.projects.map(function(p){ return p.id; });
        else if (mode === 'none') Wizard.selectedIds = [];
        else if (mode === 'invert') {
          var all = Wizard.projects.map(function(p){ return p.id; });
          Wizard.selectedIds = all.filter(function(id){ return Wizard.selectedIds.indexOf(id) === -1; });
        }
        overlay.querySelectorAll('[data-project-id]').forEach(function(cb){
          var id = parseInt(cb.getAttribute('data-project-id'), 10);
          cb.checked = Wizard.selectedIds.indexOf(id) !== -1;
        });
        updateSelCount(overlay);
      });
    });

    var dlBtn = overlay.querySelector('#dwDownloadBtn');
    if (dlBtn) dlBtn.addEventListener('click', function(){ doDownload(overlay); });

    var backBtn = overlay.querySelector('#dwStep2Back');
    if (backBtn) backBtn.addEventListener('click', function(){ renderStep1(overlay); });

    var nextBtn = overlay.querySelector('#dwStep2Next');
    if (nextBtn) nextBtn.addEventListener('click', function(){
      if (this.disabled) return;
      renderStep3(overlay);
    });
  }

  function updateSelCount(overlay) {
    var el = overlay.querySelector('#dwSelCount');
    if (el) el.textContent = fmtNum(Wizard.selectedIds.length) + ' من ' + fmtNum(Wizard.projects.length) + ' مشروع محدد';
  }

  async function doDownload(overlay) {
    if (Wizard.downloading) return;
    if (Wizard.selectedIds.length === 0) {
      Tico.toast('error', 'اختر مشروعاً واحداً على الأقل');
      return;
    }
    Wizard.downloading = true;
    var dlBtn = overlay.querySelector('#dwDownloadBtn');
    var statusEl = overlay.querySelector('#dwDownloadStatus');
    if (dlBtn) dlBtn.disabled = true;

    function setStatus(kind, ic, txt) {
      if (!statusEl) return;
      statusEl.innerHTML = '<div class="dw-status ' + kind + '"><i data-lucide="' + ic + '"></i><span>' + esc(txt) + '</span></div>';
      icon();
    }

    setStatus('loading', 'loader-2', 'جاري تجميع المشاريع...');
    try {
      var idsParam = Wizard.selectedIds.length === Wizard.projects.length
        ? 'all'
        : Wizard.selectedIds.join(',');
      var data = await Tico.api('export-my-projects?ids=' + encodeURIComponent(idsParam));
      if (!data || !data.projects || data.projects.length === 0) throw new Error('لا توجد مشاريع');

      setStatus('loading', 'loader-2', 'جاري تحميل مكتبة الضغط...');
      var JSZip = await loadJSZip();

      setStatus('loading', 'loader-2', 'جاري بناء ملف ZIP...');
      var zip = new JSZip();
      var root = zip.folder('tico-projects-' + new Date().toISOString().slice(0,10));

      data.projects.forEach(function(p){
        var folder = root.folder(p.folder || p.identifier || 'project');
        Object.keys(p.files || {}).forEach(function(fn){
          folder.file(fn, p.files[fn]);
        });
      });

      var manifest = {
        exported_at: data.exported_at,
        owner: data.owner,
        count: data.count,
        projects: data.projects.map(function(p){
          return { name: p.name, identifier: p.identifier, files: Object.keys(p.files || {}) };
        })
      };
      root.file('_manifest.json', JSON.stringify(manifest, null, 2));

      setStatus('loading', 'loader-2', 'جاري إنشاء الملف النهائي...');
      var blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });

      var dateStr = new Date().toISOString().slice(0,10);
      var filename = 'tico-projects-' + dateStr + '.zip';
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);

      Wizard.exportDone = true;
      setStatus('success', 'check-circle-2', 'تم تحميل ' + fmtNum(data.projects.length) + ' مشروع بنجاح');

      var nextBtn = overlay.querySelector('#dwStep2Next');
      if (nextBtn) {
        nextBtn.disabled = false;
        nextBtn.removeAttribute('title');
      }
      if (dlBtn) {
        dlBtn.disabled = false;
        dlBtn.innerHTML = '<i data-lucide="check-circle-2"></i> تم التحميل — يمكنك المتابعة';
      }
      icon();
      Tico.toast('success', 'تم تصدير مشاريعك بنجاح');
    } catch(err) {
      console.error('download:', err);
      setStatus('error', 'x-circle', 'فشل التصدير: ' + (err.message || 'خطأ'));
      if (dlBtn) dlBtn.disabled = false;
    } finally {
      Wizard.downloading = false;
    }
  }

  // ==================== STEP 3 ====================
  function renderStep3(overlay) {
    Wizard.step = 3;
    var isPaid = (Wizard.plan === 'pro' || Wizard.plan === 'business');

    overlay.innerHTML =
      '<div class="dw-panel">' +
        '<div class="dw-head">' +
          '<h3><i data-lucide="user-x"></i> تأكيد الحذف النهائي</h3>' +
          '<button type="button" class="dw-close" data-dw-close aria-label="إغلاق"><i data-lucide="x"></i></button>' +
        '</div>' +
        stepper(3) +
        '<div class="dw-body">' +
          '<div class="dw-final-warn">' +
            '<div class="dw-final-icon"><i data-lucide="alert-octagon"></i></div>' +
            '<h4>هذه هي الخطوة الأخيرة</h4>' +
            '<p>بمجرد الضغط على <strong>حذف نهائي</strong>، سيتم حذف حسابك وكل مشاريعك نهائياً ولا يمكن التراجع.' +
              (isPaid ? ' كما سيُلغى اشتراكك في ' + esc(Wizard.plan.toUpperCase()) + '.' : '') +
            '</p>' +
          '</div>' +
          '<div class="dw-field">' +
            '<label for="dwPassword">كلمة المرور الحالية <span class="req">*</span></label>' +
            '<input type="password" id="dwPassword" placeholder="أدخل كلمة المرور" autocomplete="current-password" maxlength="100" />' +
          '</div>' +
          '<div class="dw-field">' +
            '<label for="dwConfirm">اكتب <strong style="color:var(--danger)">DELETE</strong> للتأكيد <span class="req">*</span></label>' +
            '<input type="text" id="dwConfirm" placeholder="DELETE" autocomplete="off" style="direction:ltr;text-align:center;font-family:var(--mono);letter-spacing:2px;font-weight:900;" maxlength="10" />' +
          '</div>' +
        '</div>' +
        '<div class="dw-footer">' +
          '<button type="button" class="btn btn-secondary" id="dwStep3Back"><i data-lucide="arrow-right"></i> رجوع</button>' +
          '<button type="button" class="btn btn-danger" id="dwFinalDelete" disabled><i data-lucide="trash-2"></i> حذف نهائي</button>' +
        '</div>' +
      '</div>';

    icon();

    var pwInput = overlay.querySelector('#dwPassword');
    var cfInput = overlay.querySelector('#dwConfirm');
    var delBtn = overlay.querySelector('#dwFinalDelete');

    function checkReady() {
      if (!delBtn) return;
      var ok = pwInput && pwInput.value.length > 0 && cfInput && cfInput.value.trim().toUpperCase() === 'DELETE';
      delBtn.disabled = !ok;
    }
    if (pwInput) pwInput.addEventListener('input', checkReady);
    if (cfInput) cfInput.addEventListener('input', checkReady);

    var backBtn = overlay.querySelector('#dwStep3Back');
    if (backBtn) backBtn.addEventListener('click', function(){ renderStep2(overlay); });

    if (delBtn) delBtn.addEventListener('click', function(){ doFinalDelete(overlay, this); });
  }

  async function doFinalDelete(overlay, btn) {
    var pwInput = overlay.querySelector('#dwPassword');
    var cfInput = overlay.querySelector('#dwConfirm');
    if (!pwInput || !cfInput) return;
    var pwd = pwInput.value;
    var confirm = cfInput.value.trim().toUpperCase();
    if (!pwd) { Tico.toast('error', 'كلمة المرور مطلوبة'); return; }
    if (confirm !== 'DELETE') { Tico.toast('error', 'اكتب DELETE للتأكيد'); return; }

    btn.disabled = true;
    btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> جاري الحذف...';
    icon();

    var reason = Wizard.reason;
    if (Wizard.reason === 'other' && Wizard.reasonOther) {
      reason = 'other: ' + Wizard.reasonOther;
    }

    try {
      var res = await Tico.api('update-user', {
        method: 'POST',
        body: {
          action: 'delete_account',
          current_password: pwd,
          confirmation: 'DELETE',
          reason: reason
        }
      });
      if (res && res.success) {
        Tico.toast('success', 'تم حذف الحساب. إلى اللقاء', 3000);
        closeWizard();
        try { localStorage.clear(); } catch(e) {}
        try { sessionStorage.clear(); } catch(e) {}
        setTimeout(function(){ window.location.replace('/'); }, 1200);
      } else {
        throw new Error((res && res.message) || 'فشل الحذف');
      }
    } catch(err) {
      console.error('delete:', err);
      Tico.toast('error', err.message || 'تعذر حذف الحساب', 5000);
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="trash-2"></i> حذف نهائي';
      icon();
    }
  }

  // ==================== PUBLIC API ====================
  Tico.deleteAccountWizard = {
    open: function() {
      Wizard.reset();
      var overlay = ensureOverlay();
      overlay.classList.add('show');
      document.body.classList.add('modal-open');
      renderStep1(overlay);

      overlay.addEventListener('click', function(e){
        var closeBtn = e.target.closest('[data-dw-close]');
        if (closeBtn) {
          e.preventDefault();
          e.stopPropagation();
          closeWizard();
        }
      }, true);
    }
  };

  console.log('[Tico] 13-delete-account loaded');
})();