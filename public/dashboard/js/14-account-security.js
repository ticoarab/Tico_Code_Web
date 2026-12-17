/**
 * 14-account-security.js — نوافذ أمان الحساب متعددة الخطوات
 *
 *  - تغيير كلمة المرور:  1) كلمة المرور الحالية (أو "نسيت كلمة المرور" → رمز OTP على البريد)  2) كلمة مرور جديدة
 *  - تغيير البريد:        1) كلمة المرور  2) البريد الجديد  3) رمز OTP على البريد الجديد ثم الحفظ
 *  - اسم المستخدم:        يبقى كما هو + رابط "نسيت كلمة المرور" + نفس الحظر التصاعدي
 *  - عداد الحظر التصاعدي يُحفظ في localStorage ويُزامَن مع الخادم، فيستمر لو أُغلقت النافذة
 *  - المستوى الأخير: يُنهي الخادم الجلسة، فنُخرج المستخدم إلى صفحة الدخول
 */
(function(){
  'use strict';

  var LOCK_KEY = 'tico_acct_lock_until';
  var lockTimer = null;
  var resendTimer = null;

  var state = {
    reauth: null,
    oldPw: '',
    via: null,          // 'password' | 'otp'
    newEmail: '',
    emailVerified: false
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return Tico.escapeHtml(s); }

  function maskEmail(email) {
    var e = String(email || '');
    var at = e.indexOf('@');
    if (at < 1) return '***';
    var local = e.substring(0, at);
    return (local.length <= 2 ? local.substring(0, 1) : local.substring(0, 2)) + '***' + e.substring(at);
  }

  function fmtTime(sec) {
    sec = Math.max(0, Math.ceil(sec));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return Tico.convertDigits((m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s);
  }

  /* ============================================================
     عداد الحظر (يستمر حتى لو أُغلقت النافذة)
     ============================================================ */
  function getStoredLock() {
    try { return parseInt(localStorage.getItem(LOCK_KEY) || '0', 10) || 0; } catch(e) { return 0; }
  }
  function storeLock(until) {
    try {
      if (until > Date.now()) localStorage.setItem(LOCK_KEY, String(until));
      else localStorage.removeItem(LOCK_KEY);
    } catch(e) {}
  }

  function lockRemaining() {
    var until = getStoredLock();
    return until > Date.now() ? Math.ceil((until - Date.now()) / 1000) : 0;
  }

  /** عناصر كل نافذة تتأثر بالحظر: حقول + أزرار + لافتة العداد */
  function lockTargets() {
    return [
      { banner: 'pwLock', scope: 'changePasswordModal' },
      { banner: 'emLock', scope: 'changeEmailModal' },
      { banner: 'unLock', scope: 'changeUsernameModal' }
    ];
  }

  function paintLock() {
    var rem = lockRemaining();
    lockTargets().forEach(function(t) {
      var banner = $(t.banner);
      if (!banner) return;
      var scope = $(t.scope);
      if (rem > 0) {
        banner.hidden = false;
        var v = banner.querySelector('.as-lock-time');
        if (v) v.textContent = fmtTime(rem);
      } else {
        banner.hidden = true;
      }
      if (scope) {
        scope.querySelectorAll('[data-lockable]').forEach(function(el) { el.disabled = rem > 0; });
        scope.classList.toggle('is-locked', rem > 0);
      }
    });
    if (rem <= 0 && lockTimer) { clearInterval(lockTimer); lockTimer = null; }
  }

  function applyLock(untilMs) {
    storeLock(untilMs);
    paintLock();
    if (!lockTimer && lockRemaining() > 0) lockTimer = setInterval(paintLock, 1000);
  }

  /** مزامنة مع الخادم عند فتح أي نافذة (الخادم هو المرجع) */
  async function syncLock() {
    try {
      var data = await Tico.api('account/lock-status');
      if (data && data.locked && data.blocked_until) applyLock(data.blocked_until);
      else { storeLock(0); paintLock(); }
    } catch(e) {
      // فشل الاتصال: نبقى على القيمة المحفوظة محلياً
      paintLock();
    }
    if (lockRemaining() > 0 && !lockTimer) lockTimer = setInterval(paintLock, 1000);
  }

  /* ============================================================
     معالجة الأخطاء الأمنية — تعيد true إذا عالجتها
     ============================================================ */
  function showInline(id, message) {
    var el = $(id);
    if (!el) { Tico.toast('error', message); return; }
    el.textContent = message;
    el.hidden = !message;
  }

  function handleError(err, ctx, errorElId) {
    var d = (err && err.data) || {};
    var code = d.code;

    if (code === 'session_terminated') {
      Tico.toast('error', err.message || 'أنهينا جلستك لأسباب أمنية');
      try { localStorage.clear(); } catch(e) {}
      setTimeout(function() { window.location.replace('/login'); }, 1600);
      return true;
    }
    if (code === 'account_locked') {
      var until = d.blocked_until || (Date.now() + (d.retry_after || 60) * 1000);
      applyLock(until);
      if (errorElId) showInline(errorElId, 'تم إيقاف المحاولات مؤقتاً. كل حظر جديد يكون أطول من الذي قبله.');
      return true;
    }
    if (code === 'wrong_password') {
      var left = d.attempts_left;
      var msg = 'كلمة المرور غير صحيحة.';
      if (typeof left === 'number' && left > 0) {
        msg += ' المحاولات المتبقية قبل الإيقاف المؤقت: ' + Tico.formatNumber(left) + '.';
      }
      if (errorElId) showInline(errorElId, msg); else Tico.toast('error', msg);
      return true;
    }
    return false;
  }

  /* ============================================================
     مكوّن إدخال الرمز (6 خانات)
     ============================================================ */
  function makeOtp(container, onComplete) {
    container.innerHTML = '';
    var inputs = [];
    for (var i = 0; i < 6; i++) {
      var inp = document.createElement('input');
      inp.type = 'text';
      inp.inputMode = 'numeric';
      inp.autocomplete = i === 0 ? 'one-time-code' : 'off';
      inp.maxLength = 1;
      inp.className = 'as-otp-box';
      inp.setAttribute('aria-label', 'الرقم ' + (i + 1));
      inp.dir = 'ltr';
      container.appendChild(inp);
      inputs.push(inp);
    }
    function value() { return inputs.map(function(x) { return x.value; }).join(''); }
    function check() { if (value().length === 6 && typeof onComplete === 'function') onComplete(value()); }

    inputs.forEach(function(inp, idx) {
      inp.addEventListener('input', function() {
        this.value = this.value.replace(/\D/g, '').slice(-1);
        if (this.value && idx < 5) inputs[idx + 1].focus();
        container.classList.remove('shake');
        check();
      });
      inp.addEventListener('keydown', function(e) {
        if (e.key === 'Backspace' && !this.value && idx > 0) { inputs[idx - 1].focus(); inputs[idx - 1].value = ''; }
        if (e.key === 'ArrowLeft' && idx < 5) inputs[idx + 1].focus();
        if (e.key === 'ArrowRight' && idx > 0) inputs[idx - 1].focus();
      });
      inp.addEventListener('paste', function(e) {
        var t = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
        if (!t) return;
        e.preventDefault();
        for (var k = 0; k < 6; k++) inputs[k].value = t[k] || '';
        inputs[Math.min(t.length, 5)].focus();
        check();
      });
      inp.addEventListener('focus', function() { this.select(); });
    });

    return {
      value: value,
      clear: function() { inputs.forEach(function(x) { x.value = ''; }); inputs[0].focus(); },
      focus: function() { inputs[0].focus(); },
      disable: function(v) { inputs.forEach(function(x) { x.disabled = v; }); },
      shake: function() {
        container.classList.remove('shake');
        void container.offsetWidth;
        container.classList.add('shake');
      }
    };
  }

  /* ============================================================
     مؤقت إعادة الإرسال
     ============================================================ */
  function startResend(btn, seconds) {
    if (resendTimer) clearInterval(resendTimer);
    var left = seconds;
    function paint() {
      if (left > 0) {
        btn.disabled = true;
        btn.textContent = 'إعادة الإرسال بعد ' + fmtTime(left);
      } else {
        btn.disabled = false;
        btn.textContent = 'إعادة إرسال الرمز';
        clearInterval(resendTimer);
        resendTimer = null;
      }
    }
    paint();
    resendTimer = setInterval(function() { left--; paint(); }, 1000);
  }

  /* ============================================================
     مؤشر الخطوات + تبديل اللوحات
     ============================================================ */
  function setPane(modalId, paneId, stepIndex) {
    var modal = $(modalId);
    if (!modal) return;
    modal.querySelectorAll('.as-pane').forEach(function(p) { p.classList.toggle('active', p.id === paneId); });
    if (typeof stepIndex === 'number') {
      modal.querySelectorAll('.as-step').forEach(function(s, i) {
        s.classList.toggle('active', i === stepIndex);
        s.classList.toggle('done', i < stepIndex);
      });
    }
    Tico.refreshIcons();
    var first = modal.querySelector('.as-pane.active input:not([disabled]):not([type="hidden"])');
    var touch = false;
    try { touch = window.matchMedia('(hover: none) and (pointer: coarse)').matches; } catch(e) {}
    if (first && !touch) setTimeout(function() { try { first.focus(); } catch(e) {} }, 80);
  }

  function successFlash(containerId) {
    var el = $(containerId);
    if (!el) return;
    el.classList.add('as-success');
  }

  function resetCommon() {
    state.reauth = null; state.oldPw = ''; state.via = null; state.newEmail = ''; state.emailVerified = false;
    if (resendTimer) { clearInterval(resendTimer); resendTimer = null; }
  }

  /* ============================================================
     تغيير كلمة المرور
     ============================================================ */
  var pwOtp = null;

  function evalPasswordRules(pw, cf) {
    return [
      { ok: pw.length >= 8, label: '8 أحرف على الأقل' },
      { ok: /[a-zA-Z]/.test(pw), label: 'يحتوي على حرف واحد على الأقل' },
      { ok: /[0-9]/.test(pw), label: 'يحتوي على رقم واحد على الأقل' },
      { ok: pw.length > 0 && pw === cf, label: 'الحقلان متطابقان' },
      state.via === 'password'
        ? { ok: pw.length > 0 && pw !== state.oldPw, label: 'مختلفة عن كلمة المرور الحالية' }
        : { ok: true, label: 'مختلفة عن الحالية (نتحقق منها عند الحفظ)', soft: true }
    ];
  }

  function paintPasswordRules() {
    var pw = $('newPassword').value;
    var cf = $('confirmPassword').value;
    var rules = evalPasswordRules(pw, cf);
    var box = $('pwRules');
    var all = true;
    box.innerHTML = rules.map(function(r) {
      if (!r.ok) all = false;
      var cls = pw.length === 0 ? 'idle' : (r.ok ? 'ok' : 'bad');
      return '<li class="as-rule ' + cls + '"><i data-lucide="' + (r.ok && pw.length ? 'check-circle-2' : 'circle') + '"></i><span>' + esc(r.label) + '</span></li>';
    }).join('');
    Tico.refreshIcons();
    $('pwSaveBtn').disabled = !all || lockRemaining() > 0;
  }

  function openPassword(opts) {
    opts = opts || {};
    resetCommon();
    ['currentPassword', 'newPassword', 'confirmPassword'].forEach(function(id) { var e = $(id); if (e) e.value = ''; });
    showInline('pwVerifyError', '');
    showInline('pwSetError', '');
    showInline('pwOtpError', '');
    Tico.resetBtn($('pwNextBtn'), 'التالي', 'arrow-left');
    Tico.resetBtn($('pwSaveBtn'), 'حفظ', 'save');
    var okBox = $('pwOtpCard'); if (okBox) okBox.classList.remove('as-success');
    paintPasswordRules();

    var emailEl = $('pwMaskedEmail');
    if (emailEl) emailEl.textContent = maskEmail((Tico.state.user || {}).email);

    Tico.modal.open('changePasswordModal');
    if (opts.forgot) { setPane('changePasswordModal', 'pwPaneForgot', 0); }
    else { setPane('changePasswordModal', 'pwPane1', 0); }
    syncLock();
  }

  async function pwVerify() {
    if (lockRemaining() > 0) return;
    var pw = $('currentPassword').value;
    if (!pw) { showInline('pwVerifyError', 'أدخل كلمة المرور الحالية'); return; }
    showInline('pwVerifyError', '');
    var btn = $('pwNextBtn');
    Tico.setBtnLoading(btn, 'جاري التحقق...');
    try {
      var d = await Tico.api('account/verify-password', { method: 'POST', body: { password: pw, purpose: 'password' } });
      state.reauth = d.reauth_token; state.oldPw = pw; state.via = 'password';
      $('currentPassword').value = '';
      Tico.resetBtn(btn, 'التالي', 'arrow-left');
      setPane('changePasswordModal', 'pwPane2', 1);
      paintPasswordRules();
    } catch(err) {
      Tico.resetBtn(btn, 'التالي', 'arrow-left');
      if (!handleError(err, 'password', 'pwVerifyError')) showInline('pwVerifyError', err.message || 'تعذر التحقق');
    }
  }

  async function pwSendOtp() {
    var btn = $('pwSendOtpBtn');
    showInline('pwForgotError', '');
    Tico.setBtnLoading(btn, 'جاري الإرسال...');
    try {
      var d = await Tico.api('account/forgot/send', { method: 'POST', body: {} });
      Tico.resetBtn(btn, 'إرسال الرمز', 'send');
      $('pwMaskedEmail2').textContent = d.masked_email || maskEmail((Tico.state.user || {}).email);
      setPane('changePasswordModal', 'pwPaneOtp', 0);
      pwOtp = makeOtp($('pwOtpBoxes'), function() { pwVerifyOtp(); });
      pwOtp.focus();
      startResend($('pwResendBtn'), d.cooldown || 60);
    } catch(err) {
      Tico.resetBtn(btn, 'إرسال الرمز', 'send');
      if (err && err.data && err.data.code === 'otp_cooldown') {
        // رمز أُرسل قبل قليل: ننتقل لإدخاله
        setPane('changePasswordModal', 'pwPaneOtp', 0);
        pwOtp = makeOtp($('pwOtpBoxes'), function() { pwVerifyOtp(); });
        startResend($('pwResendBtn'), err.data.retry_after || 30);
        return;
      }
      showInline('pwForgotError', err.message || 'تعذر إرسال الرمز');
    }
  }

  async function pwResend() {
    var btn = $('pwResendBtn');
    btn.disabled = true;
    try {
      var d = await Tico.api('account/forgot/send', { method: 'POST', body: {} });
      Tico.toast('success', 'أرسلنا رمزاً جديداً');
      showInline('pwOtpError', '');
      if (pwOtp) pwOtp.clear();
      startResend(btn, d.cooldown || 60);
    } catch(err) {
      showInline('pwOtpError', err.message || 'تعذر إرسال الرمز');
      startResend(btn, (err.data && err.data.retry_after) || 30);
    }
  }

  async function pwVerifyOtp() {
    if (!pwOtp) return;
    var code = pwOtp.value();
    if (code.length !== 6) { showInline('pwOtpError', 'أدخل الرمز كاملاً (6 أرقام)'); return; }
    showInline('pwOtpError', '');
    pwOtp.disable(true);
    var btn = $('pwVerifyOtpBtn');
    Tico.setBtnLoading(btn, 'جاري التحقق...');
    try {
      var d = await Tico.api('account/forgot/verify', { method: 'POST', body: { code: code } });
      state.reauth = d.reauth_token; state.via = 'otp'; state.oldPw = '';
      Tico.resetBtn(btn, 'تحقق', 'check');
      successFlash('pwOtpCard');
      setTimeout(function() {
        setPane('changePasswordModal', 'pwPane2', 1);
        paintPasswordRules();
      }, 1100);
    } catch(err) {
      Tico.resetBtn(btn, 'تحقق', 'check');
      pwOtp.disable(false);
      pwOtp.shake();
      pwOtp.clear();
      var left = err.data && err.data.attempts_left;
      var msg = err.message || 'الرمز غير صحيح';
      if (typeof left === 'number' && left > 0 && err.data.code === 'otp_invalid') msg += ' (المحاولات المتبقية: ' + Tico.formatNumber(left) + ')';
      showInline('pwOtpError', msg);
    }
  }

  async function pwCommit(e) {
    e.preventDefault();
    var pw = $('newPassword').value;
    var cf = $('confirmPassword').value;
    var rules = evalPasswordRules(pw, cf);
    for (var i = 0; i < rules.length; i++) if (!rules[i].ok) { showInline('pwSetError', 'كلمة المرور لا تحقق كل الشروط'); return; }
    showInline('pwSetError', '');
    var btn = $('pwSaveBtn');
    Tico.setBtnLoading(btn, 'جاري الحفظ...');
    try {
      await Tico.api('account/password/commit', {
        method: 'POST',
        body: { reauth_token: state.reauth, new_password: pw, confirm_password: cf }
      });
      Tico.toast('success', 'تم تغيير كلمة المرور. أرسلنا تأكيداً إلى بريدك.');
      resetCommon();
      Tico.modal.close('changePasswordModal');
    } catch(err) {
      Tico.resetBtn(btn, 'حفظ', 'save');
      if (err.data && err.data.code === 'reauth_required') {
        showInline('pwVerifyError', 'انتهت جلسة التحقق. أعد التحقق للمتابعة.');
        resetCommon();
        setPane('changePasswordModal', 'pwPane1', 0);
        return;
      }
      showInline('pwSetError', err.message || 'تعذر تغيير كلمة المرور');
    }
  }

  /* ============================================================
     تغيير البريد الإلكتروني
     ============================================================ */
  var emOtp = null;

  function openEmail() {
    resetCommon();
    var user = Tico.state.user || {};
    var cur = $('currentEmailDisplay'); if (cur) cur.value = user.email || '—';
    ['emailCurrentPassword', 'newEmail'].forEach(function(id) { var e = $(id); if (e) e.value = ''; });
    var chk = $('emailChecklist'); if (chk) chk.innerHTML = '';
    showInline('emVerifyError', ''); showInline('emNewError', ''); showInline('emOtpError', '');
    Tico.resetBtn($('emNextBtn1'), 'التالي', 'arrow-left');
    Tico.resetBtn($('emNextBtn2'), 'التالي', 'arrow-left');
    var card = $('emOtpCard'); if (card) card.classList.remove('as-success');
    $('emCommitBtn').disabled = true;
    $('emVerifyOtpBtn').disabled = false;
    Tico.modal.open('changeEmailModal');
    setPane('changeEmailModal', 'emPane1', 0);
    syncLock();
  }

  async function emVerify() {
    if (lockRemaining() > 0) return;
    var pw = $('emailCurrentPassword').value;
    if (!pw) { showInline('emVerifyError', 'أدخل كلمة المرور الحالية'); return; }
    showInline('emVerifyError', '');
    var btn = $('emNextBtn1');
    Tico.setBtnLoading(btn, 'جاري التحقق...');
    try {
      var d = await Tico.api('account/verify-password', { method: 'POST', body: { password: pw, purpose: 'email' } });
      state.reauth = d.reauth_token; state.via = 'password';
      $('emailCurrentPassword').value = '';
      Tico.resetBtn(btn, 'التالي', 'arrow-left');
      setPane('changeEmailModal', 'emPane2', 1);
    } catch(err) {
      Tico.resetBtn(btn, 'التالي', 'arrow-left');
      if (!handleError(err, 'email', 'emVerifyError')) showInline('emVerifyError', err.message || 'تعذر التحقق');
    }
  }

  async function emStart() {
    var nv = $('newEmail').value.trim().toLowerCase();
    if (!nv) { showInline('emNewError', 'أدخل البريد الجديد'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nv)) { showInline('emNewError', 'صيغة البريد غير صحيحة'); return; }
    if (nv === String((Tico.state.user || {}).email || '').toLowerCase()) { showInline('emNewError', 'هذا هو بريدك الحالي'); return; }
    showInline('emNewError', '');
    var btn = $('emNextBtn2');
    Tico.setBtnLoading(btn, 'جاري الإرسال...');
    try {
      var d = await Tico.api('account/email/start', { method: 'POST', body: { reauth_token: state.reauth, new_email: nv } });
      state.newEmail = nv;
      Tico.resetBtn(btn, 'التالي', 'arrow-left');
      $('emMaskedNew').textContent = d.masked_email || maskEmail(nv);
      setPane('changeEmailModal', 'emPane3', 2);
      emOtp = makeOtp($('emOtpBoxes'), function() { emVerifyOtp(); });
      emOtp.focus();
      startResend($('emResendBtn'), d.cooldown || 60);
    } catch(err) {
      Tico.resetBtn(btn, 'التالي', 'arrow-left');
      if (err.data && err.data.code === 'reauth_required') {
        showInline('emVerifyError', 'انتهت جلسة التحقق. أعد إدخال كلمة المرور.');
        resetCommon();
        setPane('changeEmailModal', 'emPane1', 0);
        return;
      }
      showInline('emNewError', err.message || 'تعذر إرسال الرمز');
    }
  }

  async function emResend() {
    var btn = $('emResendBtn');
    btn.disabled = true;
    try {
      var d = await Tico.api('account/email/start', { method: 'POST', body: { reauth_token: state.reauth, new_email: state.newEmail } });
      Tico.toast('success', 'أرسلنا رمزاً جديداً');
      showInline('emOtpError', '');
      if (emOtp) emOtp.clear();
      startResend(btn, d.cooldown || 60);
    } catch(err) {
      showInline('emOtpError', err.message || 'تعذر إرسال الرمز');
      startResend(btn, (err.data && err.data.retry_after) || 30);
    }
  }

  async function emVerifyOtp() {
    if (!emOtp || state.emailVerified) return;
    var code = emOtp.value();
    if (code.length !== 6) { showInline('emOtpError', 'أدخل الرمز كاملاً (6 أرقام)'); return; }
    showInline('emOtpError', '');
    emOtp.disable(true);
    var btn = $('emVerifyOtpBtn');
    Tico.setBtnLoading(btn, 'جاري التحقق...');
    try {
      await Tico.api('account/email/verify-code', { method: 'POST', body: { reauth_token: state.reauth, code: code } });
      state.emailVerified = true;
      Tico.resetBtn(btn, 'تم التحقق', 'check');
      btn.disabled = true;
      successFlash('emOtpCard');
      $('emCommitBtn').disabled = false;
    } catch(err) {
      Tico.resetBtn(btn, 'تحقق من الرمز', 'check');
      emOtp.disable(false);
      emOtp.shake();
      emOtp.clear();
      var left = err.data && err.data.attempts_left;
      var msg = err.message || 'الرمز غير صحيح';
      if (typeof left === 'number' && left > 0 && err.data.code === 'otp_invalid') msg += ' (المحاولات المتبقية: ' + Tico.formatNumber(left) + ')';
      showInline('emOtpError', msg);
    }
  }

  async function emCommit() {
    if (!state.emailVerified) return;
    var btn = $('emCommitBtn');
    Tico.setBtnLoading(btn, 'جاري التحديث...');
    try {
      var d = await Tico.api('account/email/commit', { method: 'POST', body: { reauth_token: state.reauth } });
      if (d.user && d.user.email) {
        Tico.state.user.email = d.user.email;
        try { localStorage.setItem('user', JSON.stringify(Tico.state.user)); } catch(e) {}
      }
      Tico.toast('success', 'تم تحديث بريدك الإلكتروني. أرسلنا تأكيداً إلى العنوانين.');
      resetCommon();
      Tico.modal.close('changeEmailModal');
      if (Tico.loadSettingsPage) Tico.loadSettingsPage();
    } catch(err) {
      Tico.resetBtn(btn, 'تحديث البريد الإلكتروني', 'save');
      showInline('emOtpError', err.message || 'تعذر تحديث البريد');
    }
  }

  /* ============================================================
     ربط الأحداث
     ============================================================ */
  function openForgotFrom(modalId) {
    Tico.modal.close(modalId);
    setTimeout(function() { openPassword({ forgot: true }); }, 120);
  }

  function bind() {
    function on(id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); }

    // كلمة المرور
    on('pwVerifyForm', 'submit', function(e) { e.preventDefault(); pwVerify(); });
    on('pwForgotBtn', 'click', function() { showInline('pwForgotError', ''); setPane('changePasswordModal', 'pwPaneForgot', 0); });
    on('pwForgotBackBtn', 'click', function() { setPane('changePasswordModal', 'pwPane1', 0); });
    on('pwSendOtpBtn', 'click', pwSendOtp);
    on('pwOtpBackBtn', 'click', function() { setPane('changePasswordModal', 'pwPaneForgot', 0); });
    on('pwResendBtn', 'click', pwResend);
    on('pwVerifyOtpBtn', 'click', pwVerifyOtp);
    on('pwSetForm', 'submit', pwCommit);
    on('newPassword', 'input', paintPasswordRules);
    on('confirmPassword', 'input', paintPasswordRules);

    // البريد
    on('emVerifyForm', 'submit', function(e) { e.preventDefault(); emVerify(); });
    on('emForgotBtn', 'click', function() { openForgotFrom('changeEmailModal'); });
    on('emNewForm', 'submit', function(e) { e.preventDefault(); emStart(); });
    on('emBack2', 'click', function() { setPane('changeEmailModal', 'emPane1', 0); });
    on('emBack3', 'click', function() { setPane('changeEmailModal', 'emPane2', 1); });
    on('emResendBtn', 'click', emResend);
    on('emVerifyOtpBtn', 'click', emVerifyOtp);
    on('emCommitBtn', 'click', emCommit);

    // اسم المستخدم
    on('unForgotBtn', 'click', function() { openForgotFrom('changeUsernameModal'); });

    // عند فتح النوافذ القديمة (اسم المستخدم) نزامن الحظر
    var userBtn = document.querySelector('[data-open-username]');
    if (userBtn) userBtn.addEventListener('click', syncLock);

    // استئناف العداد إن كان هناك حظر محفوظ
    if (lockRemaining() > 0) lockTimer = setInterval(paintLock, 1000);
  }

  Tico.accountSec = {
    openPassword: openPassword,
    openEmail: openEmail,
    handleError: function(err, ctx) {
      return handleError(err, ctx, ctx === 'username' ? 'unError' : null);
    },
    isLocked: function() { return lockRemaining() > 0; },
    syncLock: syncLock,
    paintLock: paintLock
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  console.log('[Tico] 14-account-security loaded');
})();