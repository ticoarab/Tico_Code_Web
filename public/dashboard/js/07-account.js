/**
 * 07-account.js — Account page + Account modals
 */
(function(){
  'use strict';

  // ============================================================
  // Load account page
  // ============================================================
  Tico.loadAccountPage = async function() {
    var container = document.getElementById('accountContainer');
    if (!container) return;

    var u = Tico.state.user;
    if (!u) {
      container.innerHTML = '<div class="empty-state">' +
        '<div class="empty-state-icon"><i data-lucide="user-x"></i></div>' +
        '<h3>غير مسجل</h3><p>يرجى تسجيل الدخول</p></div>';
      Tico.refreshIcons();
      return;
    }

    // Fetch exports (top 3)
    var exports = [];
    try {
      var exp = await Tico.api('exports/log?limit=3');
      if (exp && exp.exports) exports = exp.exports;
    } catch(e) {}

    var plan = Tico.state.plan;
    var planLabel = Tico.const.PLAN_LIMITS[plan].labelAr;
    var joined = u.created_at ? Tico.formatDate(u.created_at) : '—';

    var html = '';

    // 1) Profile
    html +=
      '<div class="account-section">' +
        '<div class="account-section-head">' +
          '<span class="account-section-icon"><i data-lucide="user"></i></span>' +
          '<div><h2>البيانات الشخصية</h2><p>معلومات حسابك الأساسية</p></div>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field-info">' +
            '<div class="field-label">اسم المستخدم</div>' +
            '<div class="field-value">' + Tico.escapeHtml(u.username || '—') + '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="accEditUsernameBtn">' +
            '<i data-lucide="pencil"></i><span>تعديل</span>' +
          '</button>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field-info">' +
            '<div class="field-label">البريد الإلكتروني</div>' +
            '<div class="field-value ltr">' + Tico.escapeHtml(u.email || '—') + '</div>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="accEditEmailBtn">' +
            '<i data-lucide="pencil"></i><span>تعديل</span>' +
          '</button>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field-info">' +
            '<div class="field-label">عضو منذ</div>' +
            '<div class="field-value">' + joined + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    // 2) Plan (mini)
    html +=
      '<div class="account-section">' +
        '<div class="account-section-head">' +
          '<span class="account-section-icon pro"><i data-lucide="crown"></i></span>' +
          '<div><h2>الخطة</h2><p>خطتك الحالية</p></div>' +
        '</div>' +
        '<div class="plan-info-card' + (plan !== 'free' ? ' is-' + plan : '') + '">' +
          '<span class="plan-info-icon"><i data-lucide="' + (plan === 'business' ? 'building-2' : plan === 'pro' ? 'crown' : 'gift') + '"></i></span>' +
          '<div class="plan-info-body">' +
            '<div class="plan-info-name">خطة ' + planLabel +
              ' <span class="badge badge-' + plan + '">' + planLabel + '</span>' +
            '</div>' +
            '<div class="plan-info-meta">' +
              (plan === 'free' ? '20 مشروعاً · مجانية للأبد' : 'معاينة كاملة في صفحة الاشتراك') +
            '</div>' +
            '<div class="plan-info-actions">' +
              '<button type="button" class="btn btn-primary btn-sm" data-nav="subscription">' +
                '<i data-lucide="arrow-left"></i><span>صفحة الاشتراك</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    // 3) Balance
    html +=
      '<div class="account-section">' +
        '<div class="account-section-head">' +
          '<span class="account-section-icon purple"><i data-lucide="gem"></i></span>' +
          '<div><h2>الرصيد</h2><p>نقاطك المتاحة</p></div>' +
        '</div>' +
        '<div class="points-detail">' +
          '<div class="points-card gems">' +
            '<div class="points-icon">💎</div>' +
            '<div class="points-info">' +
              '<div class="points-value"><span>' + Tico.formatNumber(Tico.state.points.gems) + '</span><span class="max"> / 9</span></div>' +
              '<div class="points-label">جواهر — +3 أسبوعياً</div>' +
            '</div>' +
          '</div>' +
          '<div class="points-card gold">' +
            '<div class="points-icon">🪙</div>' +
            '<div class="points-info">' +
              '<div class="points-value"><span>' + Tico.formatNumber(Tico.state.points.gold) + '</span><span class="max"> / 15</span></div>' +
              '<div class="points-label">أموال — +5 أسبوعياً</div>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    // 4) Exports (mini)
    var exportsHtml = '';
    if (exports.length === 0) {
      exportsHtml = '<div class="empty-list-message">' +
        '<i data-lucide="package"></i><div>لا توجد تصديرات بعد</div></div>';
    } else {
      exportsHtml = '<div class="exports-list">';
      exports.forEach(function(ex) {
        var iconMap = { html: 'file-code-2', apk: 'smartphone', exe: 'monitor', ticocode: 'archive' };
        var icon = iconMap[ex.type] || 'package';
        exportsHtml +=
          '<div class="export-item">' +
            '<span class="export-icon"><i data-lucide="' + icon + '"></i></span>' +
            '<div class="export-info">' +
              '<div class="export-title">' + Tico.escapeHtml(ex.project_name || 'تصدير') + '</div>' +
              '<div class="export-meta">' + Tico.escapeHtml(ex.type || '') + ' · ' +
                (ex.status === 'success' ? 'نجح' : ex.status === 'failed' ? 'فشل' : '—') +
              '</div>' +
            '</div>' +
            '<span class="export-date">' + Tico.formatRelative(ex.created_at) + '</span>' +
          '</div>';
      });
      exportsHtml += '</div>';
    }

    html +=
      '<div class="account-section">' +
        '<div class="account-section-head">' +
          '<span class="account-section-icon"><i data-lucide="package"></i></span>' +
          '<div><h2>آخر التصديرات</h2><p>3 عمليات أخيرة</p></div>' +
        '</div>' +
        exportsHtml +
      '</div>';

    // 5) Security
    html +=
      '<div class="account-section">' +
        '<div class="account-section-head">' +
          '<span class="account-section-icon"><i data-lucide="lock"></i></span>' +
          '<div><h2>الأمان</h2><p>حماية حسابك</p></div>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field-info">' +
            '<div class="field-label">كلمة المرور</div>' +
            '<div class="field-value muted">••••••••</div>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="accEditPasswordBtn">' +
            '<i data-lucide="key-round"></i><span>تغيير</span>' +
          '</button>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field-info">' +
            '<div class="field-label">الجلسة</div>' +
            '<div class="field-value muted">تسجيل الخروج من هذا الجهاز</div>' +
          '</div>' +
          '<button type="button" class="btn btn-secondary btn-sm" id="accLogoutBtn">' +
            '<i data-lucide="log-out"></i><span>خروج</span>' +
          '</button>' +
        '</div>' +
      '</div>';

    // 6) Danger
    html +=
      '<div class="account-section" style="border-color:rgba(231,76,60,0.3)">' +
        '<div class="account-section-head">' +
          '<span class="account-section-icon danger"><i data-lucide="alert-triangle"></i></span>' +
          '<div><h2>منطقة الخطر</h2><p>إجراءات لا يمكن التراجع عنها</p></div>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field-info">' +
            '<div class="field-label">حذف الحساب</div>' +
            '<div class="field-value muted">حذف جميع بياناتك ومشاريعك نهائياً</div>' +
          '</div>' +
          '<button type="button" class="btn btn-danger btn-sm" id="accDeleteAccountBtn">' +
            '<i data-lucide="trash-2"></i><span>حذف الحساب</span>' +
          '</button>' +
        '</div>' +
      '</div>';

    container.innerHTML = html;
    Tico.refreshIcons();

    // Attach events
    var eb = document.getElementById('accEditUsernameBtn');
    if (eb) eb.addEventListener('click', openChangeUsername);

    var ee = document.getElementById('accEditEmailBtn');
    if (ee) ee.addEventListener('click', openChangeEmail);

    var ep = document.getElementById('accEditPasswordBtn');
    if (ep) ep.addEventListener('click', openChangePassword);

    var lo = document.getElementById('accLogoutBtn');
    if (lo) lo.addEventListener('click', performLogout);

    var da = document.getElementById('accDeleteAccountBtn');
    if (da) da.addEventListener('click', openDeleteAccount);
  };

  // ============================================================
  // Open modals
  // ============================================================
  function openChangePassword() {
    var f = document.getElementById('changePasswordForm');
    if (f) f.reset();
    var s = document.getElementById('passwordStrength');
    if (s) s.classList.remove('show');
    Tico.resetBtn(document.getElementById('changePasswordSubmitBtn'), 'حفظ', 'save');
    Tico.modal.open('changePasswordModal');
  }

  function openChangeUsername() {
    var i = document.getElementById('newUsername');
    if (i) i.value = Tico.state.user.username || '';
    var p = document.getElementById('usernameCurrentPassword');
    if (p) p.value = '';
    var h = document.getElementById('usernameHint');
    if (h) { h.textContent = ''; h.className = 'field-hint'; }
    Tico.resetBtn(document.getElementById('changeUsernameSubmitBtn'), 'تحديث', 'save');
    Tico.modal.open('changeUsernameModal');
  }

  function openChangeEmail() {
    var i = document.getElementById('newEmail');
    if (i) i.value = Tico.state.user.email || '';
    var p = document.getElementById('emailCurrentPassword');
    if (p) p.value = '';
    var h = document.getElementById('emailHint');
    if (h) { h.textContent = ''; h.className = 'field-hint'; }
    Tico.resetBtn(document.getElementById('changeEmailSubmitBtn'), 'تحديث', 'save');
    Tico.modal.open('changeEmailModal');
  }

  function openDeleteAccount() {
    var f = document.getElementById('deleteAccountForm');
    if (f) f.reset();
    Tico.resetBtn(document.getElementById('deleteAccountSubmitBtn'), 'حذف نهائي', 'trash-2');
    Tico.modal.open('deleteAccountModal');
  }

  async function performLogout() {
    try { await Tico.api('logout', { method: 'POST' }); } catch(e) {}
    try { localStorage.clear(); } catch(e) {}
    window.location.replace('/login');
  }

  // Sidebar logout
  function initSidebarLogout() {
    var btn = document.getElementById('sidebarLogoutBtn');
    if (btn) btn.addEventListener('click', function(e) {
      e.preventDefault();
      performLogout();
    });
  }

  // ============================================================
  // Attach modal handlers (once at boot)
  // ============================================================
  Tico.accountInit = function() {
    // Password strength + submit
    var cpForm = document.getElementById('changePasswordForm');
    if (cpForm) {
      var newPwd = document.getElementById('newPassword');
      if (newPwd) newPwd.addEventListener('input', function() {
        var v = this.value;
        var s = document.getElementById('passwordStrength');
        if (!s) return;
        if (!v) { s.classList.remove('show'); return; }
        s.classList.add('show');
        var score = 0;
        if (v.length >= 8) score++;
        if (v.length >= 12) score++;
        if (/[a-z]/.test(v) && /[A-Z]/.test(v)) score++;
        if (/[0-9]/.test(v)) score++;
        if (/[^a-zA-Z0-9]/.test(v)) score++;
        var r;
        if (score <= 1) r = { w: 25, c: 'var(--danger)', t: 'ضعيفة' };
        else if (score === 2) r = { w: 50, c: 'var(--warning)', t: 'مقبولة' };
        else if (score === 3) r = { w: 75, c: 'var(--secondary)', t: 'جيدة' };
        else r = { w: 100, c: 'var(--accent)', t: 'قوية' };
        var fill = document.getElementById('strengthFill');
        var lbl = document.getElementById('strengthLabel');
        if (fill) { fill.style.width = r.w + '%'; fill.style.background = r.c; }
        if (lbl) { lbl.textContent = r.t; lbl.style.color = r.c; }
      });

      cpForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = document.getElementById('changePasswordSubmitBtn');
        var cur = document.getElementById('currentPassword').value;
        var nw = document.getElementById('newPassword').value;
        var cf = document.getElementById('confirmPassword').value;
        if (!cur || !nw || !cf) { Tico.toast('error', 'جميع الحقول مطلوبة'); return; }
        if (nw.length < 8) { Tico.toast('error', '8 أحرف على الأقل'); return; }
        if (!/[a-zA-Z]/.test(nw) || !/[0-9]/.test(nw)) { Tico.toast('error', 'يجب أحرف وأرقام'); return; }
        if (nw !== cf) { Tico.toast('error', 'كلمتا المرور غير متطابقتين'); return; }
        Tico.setBtnLoading(btn, 'جاري الحفظ...');
        try {
          await Tico.api('update-user', {
            method: 'POST',
            body: { action: 'update_password', current_password: cur, new_password: nw, confirm_password: cf }
          });
          Tico.toast('success', 'تم تغيير كلمة المرور');
          Tico.modal.close('changePasswordModal');
        } catch(err) {
          Tico.toast('error', err.message || 'فشل');
          Tico.resetBtn(btn);
        }
      });
    }

    // Change username
    var cuForm = document.getElementById('changeUsernameForm');
    if (cuForm) {
      cuForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = document.getElementById('changeUsernameSubmitBtn');
        var nv = document.getElementById('newUsername').value.trim();
        var pw = document.getElementById('usernameCurrentPassword').value;
        if (!nv || !pw) { Tico.toast('error', 'الحقول مطلوبة'); return; }
        if (nv.length < 3) { Tico.toast('error', '3 أحرف على الأقل'); return; }
        Tico.setBtnLoading(btn, 'جاري...');
        try {
          var data = await Tico.api('update-user', {
            method: 'POST',
            body: { action: 'update_username', current_password: pw, new_username: nv }
          });
          if (data.user && data.user.username) {
            Tico.state.user.username = data.user.username;
            try { localStorage.setItem('user', JSON.stringify(Tico.state.user)); } catch(e) {}
            Tico.updateUserUI();
          }
          Tico.toast('success', 'تم التحديث');
          Tico.modal.close('changeUsernameModal');
          Tico.loadAccountPage();
        } catch(err) {
          Tico.toast('error', err.message || 'فشل');
          Tico.resetBtn(btn);
        }
      });
    }

    // Change email
    var ceForm = document.getElementById('changeEmailForm');
    if (ceForm) {
      ceForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = document.getElementById('changeEmailSubmitBtn');
        var nv = document.getElementById('newEmail').value.trim().toLowerCase();
        var pw = document.getElementById('emailCurrentPassword').value;
        if (!nv || !pw) { Tico.toast('error', 'الحقول مطلوبة'); return; }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nv)) { Tico.toast('error', 'بريد غير صحيح'); return; }
        Tico.setBtnLoading(btn, 'جاري...');
        try {
          var data = await Tico.api('update-user', {
            method: 'POST',
            body: { action: 'update_email', current_password: pw, new_email: nv }
          });
          if (data.user && data.user.email) {
            Tico.state.user.email = data.user.email;
            try { localStorage.setItem('user', JSON.stringify(Tico.state.user)); } catch(e) {}
          }
          Tico.toast('success', 'تم التحديث');
          Tico.modal.close('changeEmailModal');
          Tico.loadAccountPage();
        } catch(err) {
          Tico.toast('error', err.message || 'فشل');
          Tico.resetBtn(btn);
        }
      });
    }

    // Delete account
    var daForm = document.getElementById('deleteAccountForm');
    if (daForm) {
      daForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = document.getElementById('deleteAccountSubmitBtn');
        var pw = document.getElementById('deleteAccountPassword').value;
        var cf = document.getElementById('deleteAccountConfirm').value.trim().toUpperCase();
        if (!pw) { Tico.toast('error', 'كلمة المرور مطلوبة'); return; }
        if (cf !== 'DELETE') { Tico.toast('error', 'اكتب DELETE للتأكيد'); return; }
        Tico.setBtnLoading(btn, 'جاري الحذف...');
        try {
          await Tico.api('update-user', {
            method: 'POST',
            body: { action: 'delete_account', current_password: pw, confirmation: cf }
          });
          Tico.toast('success', 'تم حذف الحساب');
          try { localStorage.clear(); } catch(e) {}
          setTimeout(function() { window.location.replace('/'); }, 1000);
        } catch(err) {
          Tico.toast('error', err.message || 'فشل');
          Tico.resetBtn(btn);
        }
      });
    }

    initSidebarLogout();
    console.log('[Tico] 07-account loaded');
  };
})();