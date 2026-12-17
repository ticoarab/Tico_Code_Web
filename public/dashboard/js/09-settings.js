/**
 * 09-settings.js — Settings page
 *
 * الإضافات:
 *  - ✅ زر "تصدير كل المشاريع" في قسم الحساب
 *  - ✅ زر "إعادة التعيين" لنمط الحفظ
 *  - ✅ الحفاظ على كل الوظائف السابقة
 */
(function(){
  'use strict';

  Tico.settingsInit = function() {};
  Tico.settings = Tico.settings || {};

  function escapeHtml(s) {
    if (s === null || s === undefined) return '';
    var d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  }

  function debounce(fn, delay) {
    var timer = null;
    return function() {
      var args = arguments, self = this;
      if (timer) clearTimeout(timer);
      timer = setTimeout(function() { fn.apply(self, args); }, delay);
    };
  }

  function parseLocalNumber(str) {
    if (str === null || str === undefined) return NaN;
    var s = String(str).trim();
    if (!s) return NaN;
    s = s.replace(/[٠-٩]/g, function(d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)); });
    s = s.replace(/[۰-۹]/g, function(d) { return String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)); });
    s = s.replace(/[,\s]/g, '');
    var n = parseInt(s, 10);
    return Number.isFinite(n) ? n : NaN;
  }

  /* ==================== Checklists ==================== */
  function renderChecklist(containerEl, rules) {
    if (!containerEl) return;
    if (!rules || rules.length === 0) {
      containerEl.innerHTML = '';
      containerEl.classList.remove('show');
      return;
    }
    containerEl.classList.add('show');
    var html = '';
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var icon = r.state === 'success' ? 'check-circle-2' :
                 (r.state === 'error' ? 'x-circle' : 'circle');
      html += '<div class="field-checklist-item ' + (r.state || 'pending') + '">';
      html += '<i data-lucide="' + icon + '"></i>';
      html += '<span>' + escapeHtml(r.label) + '</span>';
      html += '</div>';
    }
    containerEl.innerHTML = html;
    Tico.refreshIcons();
  }

  function validateUsernameLocal(v) {
    var rules = [];
    var clean = String(v || '').trim();
    var length = clean.length;

    if (clean.length > 0 && (clean.indexOf('@') !== -1 || clean.indexOf('.') !== -1)) {
      rules.push({ key: 'email_blocked', label: 'البريد الإلكتروني غير مسموح كاسم مستخدم', state: 'error' });
      return rules;
    }

    rules.push({
      key: 'length',
      label: 'بين 3 و 30 حرفاً',
      state: clean.length === 0 ? 'pending' : (length >= 3 && length <= 30 ? 'success' : 'error')
    });
    rules.push({
      key: 'valid_chars',
      label: 'حروف وأرقام و _ فقط',
      state: clean.length === 0 ? 'pending' : (/^[a-zA-Z0-9_\u0600-\u06FF]+$/.test(clean) ? 'success' : 'error')
    });
    rules.push({
      key: 'has_letter',
      label: 'يحتوي على حرف واحد على الأقل',
      state: clean.length === 0 ? 'pending' : (/^[0-9]+$/.test(clean) ? 'error' : 'success')
    });
    return rules;
  }

  function usernameAllValid(rules) {
    for (var i = 0; i < rules.length; i++) {
      if (rules[i].state === 'error' || rules[i].state === 'pending') return false;
    }
    return true;
  }

  function generateUsernameSuggestions(base) {
    var clean = String(base || '').replace(/[^a-zA-Z0-9_\u0600-\u06FF]/g, '').substring(0, 24);
    if (!clean) return [];
    var used = {};
    var result = [];
    var suffixes = ['_1', '_2', '_3', '123', '2024', '_dev', '_me', '88', 'x', '_pro'];
    for (var i = 0; i < suffixes.length && result.length < 4; i++) {
      var candidate = clean + suffixes[i];
      if (candidate.length > 30) continue;
      if (used[candidate]) continue;
      used[candidate] = true;
      result.push(candidate);
    }
    return result;
  }

  function renderUsernameSuggestions(containerEl, base) {
    if (!containerEl) return;
    var suggestions = generateUsernameSuggestions(base);
    if (suggestions.length === 0) {
      containerEl.style.display = 'none';
      containerEl.innerHTML = '';
      return;
    }
    containerEl.style.display = 'block';
    var html = '<div class="suggestion-title"><i data-lucide="sparkles"></i> اقتراحات متاحة:</div>';
    html += '<div class="suggestion-chips">';
    for (var i = 0; i < suggestions.length; i++) {
      html += '<button type="button" class="suggestion-chip" data-suggestion="' + escapeHtml(suggestions[i]) + '">' + escapeHtml(suggestions[i]) + '</button>';
    }
    html += '</div>';
    containerEl.innerHTML = html;
    Tico.refreshIcons();

    containerEl.querySelectorAll('.suggestion-chip').forEach(function(chip) {
      chip.addEventListener('click', function() {
        var val = this.getAttribute('data-suggestion');
        var input = document.getElementById('newUsername');
        if (input) {
          input.value = val;
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
      });
    });
  }

  function validatePasswordLocal(v) {
    var clean = String(v || '');
    var rules = [];
    rules.push({ key: 'min_length', label: '8 أحرف على الأقل', state: clean.length === 0 ? 'pending' : (clean.length >= 8 ? 'success' : 'error') });
    rules.push({ key: 'has_letter', label: 'يحتوي على حرف واحد على الأقل', state: clean.length === 0 ? 'pending' : (/[a-zA-Z]/.test(clean) ? 'success' : 'error') });
    rules.push({ key: 'has_number', label: 'يحتوي على رقم واحد على الأقل', state: clean.length === 0 ? 'pending' : (/[0-9]/.test(clean) ? 'success' : 'error') });
    return rules;
  }

  function validateConfirmLocal(pwd, confirm) {
    return [{ key: 'match', label: 'كلمتا المرور متطابقتان', state: !confirm ? 'pending' : (pwd === confirm ? 'success' : 'error') }];
  }

  function validateEmailLocal(v) {
    var clean = String(v || '').trim();
    var rules = [];
    var emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    var isValid = clean.length > 0 && emailRegex.test(clean);
    rules.push({ key: 'format', label: 'صيغة البريد صحيحة', state: clean.length === 0 ? 'pending' : (isValid ? 'success' : 'error') });
    if (isValid) {
      rules.push({ key: 'not_used', label: 'البريد غير مستخدم', state: 'pending' });
    }
    return rules;
  }

  /* ==================== Availability ==================== */
  var usernameCheckAbort = null;
  var emailCheckAbort = null;

  async function checkUsernameAvailability(value) {
    if (usernameCheckAbort) { try { usernameCheckAbort.abort(); } catch(e){} }
    usernameCheckAbort = new AbortController();
    try {
      var res = await fetch('/api/check-availability?type=username&value=' + encodeURIComponent(value), {
        credentials: 'include', signal: usernameCheckAbort.signal
      });
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError') return null;
      return { available: false, valid: true, message: 'خطأ في الاتصال' };
    }
  }

  async function checkEmailAvailability(value) {
    if (emailCheckAbort) { try { emailCheckAbort.abort(); } catch(e){} }
    emailCheckAbort = new AbortController();
    try {
      var res = await fetch('/api/check-availability?type=email&value=' + encodeURIComponent(value), {
        credentials: 'include', signal: emailCheckAbort.signal
      });
      return await res.json();
    } catch (e) {
      if (e.name === 'AbortError') return null;
      return { available: false, valid: false, message: 'خطأ في الاتصال' };
    }
  }

  /* ==================== Modals ==================== */
  function openChangePasswordModal() {
    // نافذة متعددة الخطوات (14-account-security.js)
    if (Tico.accountSec) Tico.accountSec.openPassword();
  }

  function openChangeUsernameModal() {
    var user = Tico.state.user || {};
    var currentInput = document.getElementById('currentUsernameDisplay');
    if (currentInput) currentInput.value = user.username || '—';

    var i = document.getElementById('newUsername');
    if (i) i.value = '';
    var p = document.getElementById('usernameCurrentPassword');
    if (p) p.value = '';

    renderChecklist(document.getElementById('usernameChecklist'), []);
    var sug = document.getElementById('usernameSuggestion');
    if (sug) { sug.style.display = 'none'; sug.innerHTML = ''; }

    var unErr = document.getElementById('unError');
    if (unErr) { unErr.hidden = true; unErr.textContent = ''; }
    Tico.resetBtn(document.getElementById('changeUsernameSubmitBtn'), 'تحديث', 'save');
    Tico.modal.open('changeUsernameModal');
    if (Tico.accountSec) Tico.accountSec.syncLock();
  }

  function openChangeEmailModal() {
    // نافذة بثلاث خطوات مع تأكيد البريد الجديد بالرمز (14-account-security.js)
    if (Tico.accountSec) Tico.accountSec.openEmail();
  }

  /* ==================== Live validation ==================== */
  function attachLiveValidationHandlers() {
    var usernameInput = document.getElementById('newUsername');
    var usernameChecklist = document.getElementById('usernameChecklist');
    var usernameSuggestion = document.getElementById('usernameSuggestion');

    if (usernameInput) {
      var runUsernameCheck = debounce(async function(value) {
        var result = await checkUsernameAvailability(value);
        if (!result) return;
        if (value !== usernameInput.value.trim()) return;

        var rules = validateUsernameLocal(value);

        if (result.valid === false) {
          rules = rules.map(function(r) {
            if (r.key === 'valid_chars') return { key: r.key, label: r.label, state: 'error' };
            return r;
          });
          renderChecklist(usernameChecklist, rules);
          if (usernameSuggestion) usernameSuggestion.style.display = 'none';
          return;
        }

        rules.push({
          key: 'available',
          label: 'اسم المستخدم متاح',
          state: result.available ? 'success' : 'error'
        });

        renderChecklist(usernameChecklist, rules);

        if (!result.available) {
          renderUsernameSuggestions(usernameSuggestion, value);
        } else {
          if (usernameSuggestion) { usernameSuggestion.style.display = 'none'; usernameSuggestion.innerHTML = ''; }
        }
      }, 500);

      usernameInput.addEventListener('input', function() {
        var val = this.value.trim();
        if (!val) {
          renderChecklist(usernameChecklist, []);
          if (usernameSuggestion) { usernameSuggestion.style.display = 'none'; usernameSuggestion.innerHTML = ''; }
          return;
        }
        var localRules = validateUsernameLocal(val);
        renderChecklist(usernameChecklist, localRules);

        if (val.indexOf('@') !== -1 || val.indexOf('.') !== -1) {
          if (usernameSuggestion) { usernameSuggestion.style.display = 'none'; usernameSuggestion.innerHTML = ''; }
          return;
        }

        if (usernameAllValid(localRules)) {
          localRules.push({ key: 'available', label: 'جاري التحقق من التوفر...', state: 'pending' });
          renderChecklist(usernameChecklist, localRules);
          runUsernameCheck(val);
        } else {
          if (usernameSuggestion) { usernameSuggestion.style.display = 'none'; usernameSuggestion.innerHTML = ''; }
        }
      });
    }

    var newPwdInput = document.getElementById('newPassword');
    var confirmInput = document.getElementById('confirmPassword');
    var passwordChecklist = document.getElementById('passwordChecklist');
    var confirmChecklist = document.getElementById('confirmChecklist');

    function updatePasswordChecklists() {
      var pwd = newPwdInput ? newPwdInput.value : '';
      var conf = confirmInput ? confirmInput.value : '';
      renderChecklist(passwordChecklist, validatePasswordLocal(pwd));
      renderChecklist(confirmChecklist, validateConfirmLocal(pwd, conf));
    }

    if (newPwdInput) newPwdInput.addEventListener('input', updatePasswordChecklists);
    if (confirmInput) confirmInput.addEventListener('input', updatePasswordChecklists);

    var emailInput = document.getElementById('newEmail');
    var emailChecklist = document.getElementById('emailChecklist');

    if (emailInput) {
      var runEmailCheck = debounce(async function(value) {
        var result = await checkEmailAvailability(value);
        if (!result) return;
        if (value !== emailInput.value.trim().toLowerCase()) return;

        var rules = validateEmailLocal(value);
        if (result.valid === false) {
          rules = rules.map(function(r) {
            if (r.key === 'format') return { key: r.key, label: r.label, state: 'error' };
            return r;
          });
          renderChecklist(emailChecklist, rules);
          return;
        }
        rules = rules.map(function(r) {
          if (r.key === 'not_used') {
            return { key: r.key, label: 'البريد غير مستخدم', state: result.available ? 'success' : 'error' };
          }
          return r;
        });
        renderChecklist(emailChecklist, rules);
      }, 500);

      emailInput.addEventListener('input', function() {
        var val = this.value.trim().toLowerCase();
        if (!val) { renderChecklist(emailChecklist, []); return; }
        var localRules = validateEmailLocal(val);
        renderChecklist(emailChecklist, localRules);
        var formatOk = false;
        for (var i = 0; i < localRules.length; i++) {
          if (localRules[i].key === 'format' && localRules[i].state === 'success') formatOk = true;
        }
        if (formatOk) runEmailCheck(val);
      });
    }
  }

  /* ==================== Mobile tabs ==================== */
  Tico.settings.showSettingsTab = function(tab) {
    var container = document.getElementById('settingsContainer');
    if (!container) return;

    if (tab === 'appearance') tab = 'interface';

    if (!tab) {
      container.classList.remove('mobile-section-open');
      container.querySelectorAll('.settings-section').forEach(function(s) {
        s.classList.remove('mobile-active');
      });
    } else {
      container.querySelectorAll('.settings-section').forEach(function(s) {
        s.classList.remove('mobile-active');
      });
      var section = container.querySelector('.settings-section[data-settings-id="' + tab + '"]');
      if (section) {
        section.classList.add('mobile-active');
        container.classList.add('mobile-section-open');
      }
    }

    window.scrollTo(0, 0);
    Tico.refreshIcons();
  };

  /* ==================== Interval label helper ==================== */
  function formatIntervalLabel(seconds) {
    var fmt = Tico.formatNumber;
    if (seconds === 60) return fmt(60) + ' ثانية';
    if (seconds === 180) return fmt(3) + ' دقائق';
    if (seconds === 300) return fmt(5) + ' دقائق';
    if (seconds === 600) return fmt(10) + ' دقائق';
    if (seconds === 1800) return fmt(30) + ' دقيقة';
    if (seconds === 3600) return 'ساعة';
    if (seconds === 7200) return 'ساعتان';
    return fmt(seconds) + ' ثانية';
  }

  /* ==================== Main render ==================== */
  Tico.loadSettingsPage = function() {
    var container = document.getElementById('settingsContainer');
    if (!container) return;

    var user = Tico.state.user || {};
    var plan = Tico.state.plan || 'free';
    var prefs = Tico.state.preferences || {};
    var planLabels = { free: 'Free', pro: 'Pro', business: 'Business' };
    var appName = 'تيكو كود';
    var appVersion = Tico.convertDigits('0.2 Alpha');
    var companyName = 'تيكو عرب';
    var fmt = Tico.formatNumber;

    var joinedDate = '—';
    if (user.created_at) {
      try {
        var d = new Date(user.created_at);
        if (!isNaN(d.getTime())) joinedDate = Tico.formatDate(d.toISOString());
      } catch(e){}
    }

    var html = '';

    /* ============ Mobile menu ============ */
    html += '<div class="settings-mobile-menu">';
    html += '  <button type="button" class="settings-nav-card" data-settings-target="account">';
    html += '    <span class="nav-icon"><i data-lucide="user"></i></span>';
    html += '    <span class="nav-text"><span class="nav-title">الحساب</span><span class="nav-sub">بياناتك، كلمة المرور، تسجيل الخروج</span></span>';
    html += '    <i data-lucide="chevron-left" class="nav-arrow"></i>';
    html += '  </button>';
    html += '  <button type="button" class="settings-nav-card" data-settings-target="interface">';
    html += '    <span class="nav-icon"><i data-lucide="palette"></i></span>';
    html += '    <span class="nav-text"><span class="nav-title">الواجهة</span><span class="nav-sub">سمة المنصة، شكل الأرقام</span></span>';
    html += '    <i data-lucide="chevron-left" class="nav-arrow"></i>';
    html += '  </button>';
    html += '  <button type="button" class="settings-nav-card" data-settings-target="editor">';
    html += '    <span class="nav-icon"><i data-lucide="pencil-ruler"></i></span>';
    html += '    <span class="nav-text"><span class="nav-title">إعدادات المحرر</span><span class="nav-sub">حجم الخط، الحفظ التلقائي، نظام الحفظ</span></span>';
    html += '    <i data-lucide="chevron-left" class="nav-arrow"></i>';
    html += '  </button>';
    html += '  <button type="button" class="settings-nav-card" data-settings-target="about">';
    html += '    <span class="nav-icon"><i data-lucide="info"></i></span>';
    html += '    <span class="nav-text"><span class="nav-title">حول المنصة</span><span class="nav-sub">معلومات وروابط</span></span>';
    html += '    <i data-lucide="chevron-left" class="nav-arrow"></i>';
    html += '  </button>';
    html += '</div>';

    /* ============ Account ============ */
    html += '<div class="settings-section" data-settings-id="account">';
    html += '  <button type="button" class="mobile-section-back" data-settings-back><i data-lucide="arrow-right"></i> رجوع</button>';
    html += '  <div class="section-header-inline">';
    html += '    <span class="section-icon"><i data-lucide="user"></i></span>';
    html += '    <h3>الحساب</h3>';
    html += '  </div>';

    // username
    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="user"></i> اسم المستخدم</span>';
    html += '    <div class="item-value">';
    html += '      <span class="value-text" id="currentUsername">' + escapeHtml(user.username || '—') + '</span>';
    html += '      <button class="change-btn" id="changeUsernameBtn" type="button"><i data-lucide="pencil"></i> تغيير</button>';
    html += '    </div>';
    html += '  </div>';

    // email
    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="mail"></i> البريد الإلكتروني</span>';
    html += '    <div class="item-value">';
    html += '      <span class="value-text" id="currentEmail">' + escapeHtml(user.email || '—') + '</span>';
    html += '      <button class="change-btn" id="changeEmailBtn" type="button"><i data-lucide="pencil"></i> تغيير</button>';
    html += '    </div>';
    html += '  </div>';

    // password
    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="lock"></i> كلمة المرور</span>';
    html += '    <div class="item-value">';
    html += '      <span class="value-text">••••••••</span>';
    html += '      <button class="change-btn" id="changePasswordBtn" type="button"><i data-lucide="key-round"></i> تغيير</button>';
    html += '    </div>';
    html += '  </div>';

    // joined date
    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="calendar"></i> عضو منذ</span>';
    html += '    <div class="item-value">';
    html += '      <span class="value-text" style="direction:rtl;text-align:right;">' + joinedDate + '</span>';
    html += '    </div>';
    html += '  </div>';

    // plan
    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="crown"></i> الخطة الحالية</span>';
    html += '    <div class="item-value">';
    html += '      <span class="badge badge-' + plan + '">' + (planLabels[plan] || 'Free') + '</span>';
    html += '    </div>';
    html += '  </div>';

    // ✅ جديد: تصدير كل المشاريع
    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="download"></i> تصدير كل المشاريع</span>';
    html += '    <div class="item-value">';
    html += '      <button class="change-btn" id="exportAllProjectsBtn" type="button" style="background:linear-gradient(135deg,var(--secondary),var(--primary));"><i data-lucide="archive"></i> تصدير ZIP</button>';
    html += '    </div>';
    html += '  </div>';

    // actions
    html += '  <div class="account-actions">';
    html += '    <button class="logout-btn-full" id="settingsLogoutBtn" type="button"><i data-lucide="log-out"></i> تسجيل الخروج</button>';
    html += '    <button class="delete-btn-full" id="settingsDeleteAccountBtn" type="button"><i data-lucide="user-x"></i> حذف الحساب</button>';
    html += '  </div>';
    html += '</div>';

    /* ============ Interface ============ */
    var storedTheme = Tico.theme.getStored() || 'system';
    var currentNumberFormat = (prefs.numberFormat === 'arabic') ? 'arabic' : 'western';

    html += '<div class="settings-section" data-settings-id="interface">';
    html += '  <button type="button" class="mobile-section-back" data-settings-back><i data-lucide="arrow-right"></i> رجوع</button>';
    html += '  <div class="section-header-inline">';
    html += '    <span class="section-icon"><i data-lucide="palette"></i></span>';
    html += '    <h3>الواجهة</h3>';
    html += '  </div>';

    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="sun-moon"></i> سمة المنصة</span>';
    html += '    <div class="settings-control" style="max-width: 100%;">';
    html += '      <div class="theme-options-group">';
    html += '        <button type="button" class="theme-option-btn ' + (storedTheme === 'system' ? 'active' : '') + '" data-theme-val="system">تلقائي</button>';
    html += '        <button type="button" class="theme-option-btn ' + (storedTheme === 'light' ? 'active' : '') + '" data-theme-val="light">فاتح</button>';
    html += '        <button type="button" class="theme-option-btn ' + (storedTheme === 'dark' ? 'active' : '') + '" data-theme-val="dark">داكن</button>';
    html += '      </div>';
    html += '    </div>';
    html += '  </div>';

    html += '  <div class="settings-item">';
    html += '    <span class="item-label"><i data-lucide="hash"></i> شكل الأرقام</span>';
    html += '    <div class="settings-control" style="max-width: 100%;">';
    html += '      <div class="number-format-group">';
    html += '        <button type="button" class="number-format-btn ' + (currentNumberFormat === 'western' ? 'active' : '') + '" data-number-format="western">123</button>';
    html += '        <button type="button" class="number-format-btn ' + (currentNumberFormat === 'arabic' ? 'active' : '') + '" data-number-format="arabic">١٢٣</button>';
    html += '      </div>';
    html += '    </div>';
    html += '  </div>';

    html += '</div>';

    /* ============ Editor ============ */
    html += '<div class="settings-section" data-settings-id="editor">';
    html += '  <button type="button" class="mobile-section-back" data-settings-back><i data-lucide="arrow-right"></i> رجوع</button>';
    html += '  <div class="section-header-inline">';
    html += '    <span class="section-icon"><i data-lucide="pencil-ruler"></i></span>';
    html += '    <h3>إعدادات المحرر</h3>';
    html += '  </div>';

    // font size
    html += '  <div class="settings-subsection">';
    html += '    <div class="settings-subsection-title"><i data-lucide="type"></i> حجم الخط</div>';
    html += '    <div class="settings-item">';
    html += '      <span class="item-label"><i data-lucide="case-sensitive"></i> حجم الخط في المحرر</span>';
    html += '      <div class="settings-control">';
    html += '        <div class="font-size-control">';
    html += '          <span class="fs-edge-label min">A</span>';
    html += '          <input type="range" id="fontSizeRange" min="12" max="28" value="' + (prefs.fontSize || 16) + '" step="1" />';
    html += '          <span class="fs-edge-label max">A</span>';
    html += '          <span class="font-size-value-badge"><span id="fontSizeDisplay">' + fmt(prefs.fontSize || 16) + '</span><span class="unit">px</span></span>';
    html += '        </div>';
    html += '      </div>';
    html += '    </div>';
    html += '  </div>';

    // auto-save
    var presetIntervals = ['60','180','300','600','1800','3600','7200'];
    var savedInterval = prefs.saveInterval ? parseInt(prefs.saveInterval, 10) : 60;
    var useCustomInterval = presetIntervals.indexOf(String(savedInterval)) === -1;
    var displayIntervalValue = useCustomInterval ? savedInterval : 120;

    html += '  <div class="settings-subsection">';
    html += '    <div class="settings-subsection-title"><i data-lucide="save"></i> الحفظ التلقائي</div>';
    html += '    <div class="settings-item">';
    html += '      <span class="item-label"><i data-lucide="zap"></i> تفعيل الحفظ التلقائي</span>';
    html += '      <label class="switch"><input type="checkbox" id="autoSaveToggle" ' + (prefs.autoSave !== false ? 'checked' : '') + ' /><span class="slider"></span></label>';
    html += '    </div>';
    html += '    <div class="settings-item" id="saveIntervalItem">';
    html += '      <span class="item-label"><i data-lucide="timer"></i> مؤقت الحفظ</span>';
    html += '      <div class="settings-control">';
    html += '        <div class="timer-input-group">';
    html += '          <select id="saveIntervalSelect">';
    html += '            <option value="60"' + (savedInterval === 60 && !useCustomInterval ? ' selected' : '') + '>' + formatIntervalLabel(60) + '</option>';
    html += '            <option value="180"' + (savedInterval === 180 ? ' selected' : '') + '>' + formatIntervalLabel(180) + '</option>';
    html += '            <option value="300"' + (savedInterval === 300 ? ' selected' : '') + '>' + formatIntervalLabel(300) + '</option>';
    html += '            <option value="600"' + (savedInterval === 600 ? ' selected' : '') + '>' + formatIntervalLabel(600) + '</option>';
    html += '            <option value="1800"' + (savedInterval === 1800 ? ' selected' : '') + '>' + formatIntervalLabel(1800) + '</option>';
    html += '            <option value="3600"' + (savedInterval === 3600 ? ' selected' : '') + '>' + formatIntervalLabel(3600) + '</option>';
    html += '            <option value="7200"' + (savedInterval === 7200 ? ' selected' : '') + '>' + formatIntervalLabel(7200) + '</option>';
    html += '            <option value="custom"' + (useCustomInterval ? ' selected' : '') + '>وقت مخصص</option>';
    html += '          </select>';
    html += '          <i data-lucide="chevron-down" class="timer-arrow-icon"></i>';
    html += '          <button type="button" class="reset-btn" id="resetSaveIntervalBtn" title="إعادة تعيين"><i data-lucide="rotate-ccw" style="width:14px;height:14px;"></i></button>';
    html += '        </div>';
    html += '      </div>';
    html += '    </div>';
    html += '    <div class="settings-item" id="customSaveIntervalItem" style="display:' + (useCustomInterval ? 'flex' : 'none') + ';">';
    html += '      <span class="item-label"><i data-lucide="clock"></i> قيمة مخصصة</span>';
    html += '      <div class="settings-control">';
    html += '        <div class="custom-time-input-wrapper">';
    html += '          <input type="text" inputmode="numeric" pattern="[0-9٠-٩۰-۹]*" id="customSaveIntervalInput" maxlength="6" value="' + fmt(displayIntervalValue) + '" placeholder="' + fmt(120) + '" />';
    html += '          <span>ثانية</span>';
    html += '        </div>';
    html += '      </div>';
    html += '    </div>';
    html += '    <div class="settings-item">';
    html += '      <span class="item-label"><i data-lucide="bell"></i> إظهار إشعار بعد الحفظ التلقائي</span>';
    html += '      <label class="switch"><input type="checkbox" id="autoSaveNotifyToggle" ' + (prefs.autoSaveNotify !== false ? 'checked' : '') + ' /><span class="slider"></span></label>';
    html += '    </div>';
    html += '  </div>';

    // save system
    var savedSaveMode = prefs.saveMode || 'unspecified';
    html += '  <div class="settings-subsection">';
    html += '    <div class="settings-subsection-title"><i data-lucide="folder-cog"></i> نظام الحفظ</div>';
    html += '    <div class="settings-item">';
    html += '      <span class="item-label"><i data-lucide="layers"></i> نمط الحفظ</span>';
    html += '      <div class="settings-control">';
    html += '        <div class="timer-input-group">';
    html += '          <select id="saveModeSelect">';
    html += '            <option value="current"' + (savedSaveMode === 'current' ? ' selected' : '') + '>حفظ الملف المفتوح فقط</option>';
    html += '            <option value="all"' + (savedSaveMode === 'all' ? ' selected' : '') + '>حفظ الكل</option>';
    html += '            <option value="unspecified"' + (savedSaveMode === 'unspecified' ? ' selected' : '') + '>سؤال في كل مرة</option>';
    html += '          </select>';
    html += '          <i data-lucide="chevron-down" class="timer-arrow-icon"></i>';
    // ✅ جديد: زر إعادة تعيين نمط الحفظ
    html += '          <button type="button" class="reset-btn" id="resetSaveModeBtn" title="إعادة تعيين إلى الافتراضي"><i data-lucide="rotate-ccw" style="width:14px;height:14px;"></i></button>';
    html += '        </div>';
    html += '      </div>';
    html += '    </div>';
    html += '  </div>';

    html += '</div>';

    /* ============ About ============ */
    html += '<div class="settings-section" data-settings-id="about">';
    html += '  <button type="button" class="mobile-section-back" data-settings-back><i data-lucide="arrow-right"></i> رجوع</button>';
    html += '  <div class="section-header-inline">';
    html += '    <span class="section-icon"><i data-lucide="info"></i></span>';
    html += '    <h3>حول المنصة</h3>';
    html += '  </div>';
    html += '  <div class="about-hero">';
    html += '    <div class="about-logo"><img src="/assets/logo.png" alt="شعار" style="width:100%;height:100%;object-fit:cover;" /></div>';
    html += '    <div class="about-hero-name">' + appName + '</div>';
    html += '    <div class="about-hero-tagline">منصة تطوير سحابية عربية</div>';
    html += '    <span class="about-version-badge"><i data-lucide="tag"></i> <span>' + appVersion + '</span></span>';
    html += '  </div>';
    html += '  <div class="about-info-grid">';
    html += '    <div class="about-info-item">';
    html += '      <span class="about-info-icon"><i data-lucide="building-2"></i></span>';
    html += '      <div class="about-info-content">';
    html += '        <span class="about-info-label">الشركة المطورة</span>';
    html += '        <span class="about-info-value">' + companyName + '</span>';
    html += '      </div>';
    html += '    </div>';
    html += '  </div>';
    html += '  <div class="platform-links">';
    html += '    <a href="/privacy" target="_blank" rel="noopener" class="link-btn"><i data-lucide="shield-check"></i> سياسة الخصوصية</a>';
    html += '    <a href="/terms" target="_blank" rel="noopener" class="link-btn"><i data-lucide="file-text"></i> شروط الاستخدام</a>';
    html += '    <a href="/faq" target="_blank" rel="noopener" class="link-btn"><i data-lucide="circle-help"></i> الأسئلة الشائعة</a>';
    html += '    <a href="/contact" target="_blank" rel="noopener" class="link-btn"><i data-lucide="mail"></i> تواصل معنا</a>';
    html += '  </div>';
    html += '</div>';

    container.innerHTML = html;
    Tico.refreshIcons();
    attachSettingsHandlers();
    attachLiveValidationHandlers();
  };

  function attachSettingsHandlers() {
    var prefs = Tico.state.preferences || {};

    /* Theme */
    var themeBtns = document.querySelectorAll('.theme-option-btn');
    themeBtns.forEach(function(btn) {
      btn.addEventListener('click', function() {
        var val = this.getAttribute('data-theme-val');
        themeBtns.forEach(function(b) { b.classList.remove('active'); });
        this.classList.add('active');
        Tico.theme.set(val);
      });
    });

    /* Number format */
    var numBtns = document.querySelectorAll('.number-format-btn');
    numBtns.forEach(function(btn) {
      btn.addEventListener('click', function() {
        var fmt = this.getAttribute('data-number-format');
        if (fmt !== 'western' && fmt !== 'arabic') return;
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.numberFormat = fmt;
        try { localStorage.setItem('userPreferences', JSON.stringify(Tico.state.preferences)); } catch(e){}
        Tico.savePreferences();
        numBtns.forEach(function(b) { b.classList.remove('active'); });
        this.classList.add('active');
        Tico.toast('success', 'تم تغيير شكل الأرقام');
        setTimeout(function() {
          var parsed = Tico.router.parseURL(window.location.pathname);
          Tico.router.navigate(parsed.page, parsed.tab, { replace: true });
        }, 200);
      });
    });

    /* Font size */
    var fsRange = document.getElementById('fontSizeRange');
    var fsValue = document.getElementById('fontSizeDisplay');
    if (fsRange) {
      fsRange.addEventListener('input', function() {
        if (fsValue) fsValue.textContent = Tico.formatNumber(this.value);
      });
      fsRange.addEventListener('change', function() {
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.fontSize = parseInt(this.value, 10) || 16;
        Tico.savePreferences();
      });
    }

    /* Auto-save */
    var autoSaveToggle = document.getElementById('autoSaveToggle');
    var saveIntervalSelect = document.getElementById('saveIntervalSelect');
    var customSaveIntervalItem = document.getElementById('customSaveIntervalItem');
    var customSaveIntervalInput = document.getElementById('customSaveIntervalInput');
    var resetIntervalBtn = document.getElementById('resetSaveIntervalBtn');

    if (autoSaveToggle) {
      autoSaveToggle.addEventListener('change', function() {
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.autoSave = this.checked;
        Tico.savePreferences();
      });
    }

    if (saveIntervalSelect) {
      saveIntervalSelect.addEventListener('change', function() {
        var val = this.value;
        if (val === 'custom') {
          if (customSaveIntervalItem) customSaveIntervalItem.style.display = 'flex';
        } else {
          if (customSaveIntervalItem) customSaveIntervalItem.style.display = 'none';
          Tico.state.preferences = Tico.state.preferences || {};
          Tico.state.preferences.saveInterval = parseInt(val, 10) || 60;
          Tico.savePreferences();
        }
      });
    }

    if (customSaveIntervalInput) {
      customSaveIntervalInput.addEventListener('change', function() {
        var n = parseLocalNumber(this.value);
        if (!Number.isFinite(n) || n < 5) n = 5;
        if (n > 7200) n = 7200;
        this.value = Tico.formatNumber(n);
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.saveInterval = n;
        Tico.savePreferences();
      });
    }

    if (resetIntervalBtn) {
      resetIntervalBtn.addEventListener('click', function() {
        if (saveIntervalSelect) saveIntervalSelect.value = '60';
        if (customSaveIntervalItem) customSaveIntervalItem.style.display = 'none';
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.saveInterval = 60;
        Tico.savePreferences();
        Tico.toast('info', 'تمت إعادة تعيين المؤقت إلى ' + Tico.formatNumber(60) + ' ثانية');
      });
    }

    /* Auto-save notify */
    var autoSaveNotifyToggle = document.getElementById('autoSaveNotifyToggle');
    if (autoSaveNotifyToggle) {
      autoSaveNotifyToggle.addEventListener('change', function() {
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.autoSaveNotify = this.checked;
        Tico.savePreferences();
      });
    }

    /* Save mode */
    var saveModeSelect = document.getElementById('saveModeSelect');
    if (saveModeSelect) {
      saveModeSelect.addEventListener('change', function() {
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.saveMode = this.value;
        Tico.savePreferences();
      });
    }

    /* ✅ زر إعادة تعيين نمط الحفظ */
    var resetSaveModeBtn = document.getElementById('resetSaveModeBtn');
    if (resetSaveModeBtn) {
      resetSaveModeBtn.addEventListener('click', function() {
        if (saveModeSelect) saveModeSelect.value = 'unspecified';
        Tico.state.preferences = Tico.state.preferences || {};
        Tico.state.preferences.saveMode = 'unspecified';
        Tico.savePreferences();
        Tico.toast('info', 'تمت إعادة تعيين نمط الحفظ إلى "سؤال في كل مرة"');
      });
    }

    /* Account buttons */
    var btnUsername = document.getElementById('changeUsernameBtn');
    if (btnUsername) btnUsername.addEventListener('click', openChangeUsernameModal);

    var btnEmail = document.getElementById('changeEmailBtn');
    if (btnEmail) btnEmail.addEventListener('click', openChangeEmailModal);

    var btnPassword = document.getElementById('changePasswordBtn');
    if (btnPassword) btnPassword.addEventListener('click', openChangePasswordModal);

    var btnLogout = document.getElementById('settingsLogoutBtn');
    if (btnLogout) btnLogout.addEventListener('click', performLogout);

    var btnDelete = document.getElementById('settingsDeleteAccountBtn');
    if (btnDelete) btnDelete.addEventListener('click', function() {
      if (Tico.deleteAccountWizard && typeof Tico.deleteAccountWizard.open === 'function') {
        Tico.deleteAccountWizard.open();
      } else {
        Tico.modal.open('deleteAccountModal');
      }
    });

    /* ✅ زر تصدير كل المشاريع */
    var btnExportAll = document.getElementById('exportAllProjectsBtn');
    if (btnExportAll) {
      btnExportAll.addEventListener('click', function() {
        openExportAllProjects();
      });
    }

    /* Mobile navigation */
    var container = document.getElementById('settingsContainer');
    if (container) {
      container.querySelectorAll('.settings-nav-card').forEach(function(card) {
        card.addEventListener('click', function() {
          var target = this.getAttribute('data-settings-target');
          if (!target) return;
          Tico.router.navigate('settings', target);
        });
      });
      container.querySelectorAll('[data-settings-back]').forEach(function(btn) {
        btn.addEventListener('click', function() {
          Tico.router.navigate('settings', null);
        });
      });
    }
  }

  /* ==================== تصدير كل المشاريع ==================== */
  function openExportAllProjects() {
    Tico.api('get-projects').then(function(data) {
      var projects = (data && data.projects) || [];

      if (projects.length === 0) {
        Tico.toast('info', 'لا توجد مشاريع لتصديرها');
        return;
      }

      var overlayId = 'exportAllOverlay';
      var existing = document.getElementById(overlayId);
      if (existing) existing.remove();

      var itemsHtml = projects.map(function(p) {
        return '<label class="export-proj-item" style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;cursor:pointer;font-size:0.85rem;font-weight:600;color:var(--text-dark);">' +
          '<input type="checkbox" data-proj-id="' + p.id + '" checked style="width:16px;height:16px;accent-color:var(--secondary);" />' +
          '<i data-lucide="folder" style="width:14px;height:14px;color:var(--secondary);"></i>' +
          '<span>' + escapeHtml(p.project_name) + '</span>' +
        '</label>';
      }).join('');

      var overlay = document.createElement('div');
      overlay.id = overlayId;
      overlay.className = 'modal show';
      overlay.setAttribute('aria-hidden', 'false');
      overlay.innerHTML =
        '<div class="modal-box modal-lg">' +
          '<div class="modal-head">' +
            '<h3><i data-lucide="archive"></i> تصدير كل المشاريع</h3>' +
            '<button type="button" class="modal-close" data-close-export aria-label="إغلاق"><i data-lucide="x"></i></button>' +
          '</div>' +
          '<div class="modal-body">' +
            '<div style="background:rgba(0,168,204,0.08);border:1px solid rgba(0,168,204,0.25);border-right:3px solid var(--secondary);border-radius:10px;padding:12px 14px;font-size:0.84rem;margin-bottom:14px;line-height:1.65;">' +
              '<strong>نصيحة:</strong> اختر المشاريع التي تريد تصديرها. سيتم إنشاء ملف <strong>ZIP</strong> يحتوي على مجلد لكل مشروع مع كل ملفاته.' +
            '</div>' +
            '<div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap;">' +
              '<button type="button" class="btn btn-secondary btn-sm" data-sel="all">تحديد الكل</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-sel="none">إلغاء التحديد</button>' +
              '<button type="button" class="btn btn-secondary btn-sm" data-sel="invert">عكس التحديد</button>' +
            '</div>' +
            '<div id="exportAllList" style="max-height:280px;overflow-y:auto;border:1.5px solid var(--panel-border);border-radius:10px;padding:6px;background:var(--panel-bg-soft);">' +
              itemsHtml +
            '</div>' +
            '<div style="font-size:0.78rem;color:var(--text-muted);font-weight:700;margin-top:8px;" id="exportSelCount">' + Tico.formatNumber(projects.length) + ' من ' + Tico.formatNumber(projects.length) + ' مشروع محدد</div>' +
          '</div>' +
          '<div class="modal-actions">' +
            '<button type="button" class="btn btn-primary" id="exportAllConfirmBtn" style="width:100%;"><i data-lucide="download"></i> تحميل ZIP</button>' +
          '</div>' +
        '</div>';

      document.body.appendChild(overlay);
      Tico.refreshIcons();
      document.body.classList.add('modal-open');

      function close() {
        overlay.classList.remove('show');
        document.body.classList.remove('modal-open');
        setTimeout(function(){ if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 250);
      }

      overlay.querySelector('[data-close-export]').addEventListener('click', close);
      overlay.addEventListener('click', function(e){ if (e.target === overlay) e.stopPropagation(); });

      function updateCount() {
        var checked = overlay.querySelectorAll('[data-proj-id]:checked').length;
        var el = overlay.querySelector('#exportSelCount');
        if (el) el.textContent = Tico.formatNumber(checked) + ' من ' + Tico.formatNumber(projects.length) + ' مشروع محدد';
      }
      overlay.querySelectorAll('[data-proj-id]').forEach(function(cb) {
        cb.addEventListener('change', updateCount);
      });

      overlay.querySelectorAll('[data-sel]').forEach(function(btn) {
        btn.addEventListener('click', function() {
          var mode = this.getAttribute('data-sel');
          var boxes = overlay.querySelectorAll('[data-proj-id]');
          if (mode === 'all') boxes.forEach(function(b){ b.checked = true; });
          else if (mode === 'none') boxes.forEach(function(b){ b.checked = false; });
          else if (mode === 'invert') boxes.forEach(function(b){ b.checked = !b.checked; });
          updateCount();
        });
      });

      overlay.querySelector('#exportAllConfirmBtn').addEventListener('click', function() {
        var ids = [];
        overlay.querySelectorAll('[data-proj-id]:checked').forEach(function(cb) {
          ids.push(parseInt(cb.getAttribute('data-proj-id'), 10));
        });
        if (ids.length === 0) {
          Tico.toast('error', 'اختر مشروعاً واحداً على الأقل');
          return;
        }
        close();
        doExportProjects(ids, projects.length);
      });
    }).catch(function(err) {
      Tico.toast('error', 'تعذر جلب المشاريع: ' + (err.message || 'خطأ'));
    });
  }

  async function doExportProjects(ids, totalCount) {
    if (!window.JSZip) {
      // Load JSZip
      try {
        await new Promise(function(resolve, reject) {
          var s = document.createElement('script');
          s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
      } catch(e) {
        Tico.toast('error', 'تعذر تحميل مكتبة الضغط');
        return;
      }
    }

    var toastId = Tico.toast('info', 'جاري تحميل المشاريع...', 60000);

    try {
      var idsParam = ids.length === totalCount ? 'all' : ids.join(',');
      var data = await Tico.api('export-my-projects?ids=' + encodeURIComponent(idsParam));
      if (!data || !data.projects || data.projects.length === 0) throw new Error('لا توجد مشاريع');

      var zip = new JSZip();
      var root = zip.folder('tico-projects-' + new Date().toISOString().slice(0,10));

      data.projects.forEach(function(p) {
        var folder = root.folder(p.folder || p.identifier || 'project');
        Object.keys(p.files || {}).forEach(function(fn) {
          folder.file(fn, p.files[fn]);
        });
      });

      var manifest = {
        exported_at: data.exported_at,
        owner: data.owner,
        count: data.count,
        projects: data.projects.map(function(p) {
          return { name: p.name, identifier: p.identifier, files: Object.keys(p.files || {}) };
        })
      };
      root.file('_manifest.json', JSON.stringify(manifest, null, 2));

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

      Tico.toast('success', 'تم تصدير ' + Tico.formatNumber(data.projects.length) + ' مشروع');
    } catch(err) {
      console.error('export all:', err);
      Tico.toast('error', 'فشل التصدير: ' + (err.message || 'خطأ'));
    }
  }

  /* تسجيل الخروج: نافذة تأكيد بدل نافذة المتصفح */
  function performLogout() {
    Tico.modal.open('logoutModal');
  }

  async function confirmLogout() {
    var btn = document.getElementById('logoutConfirmBtn');
    if (btn) Tico.setBtnLoading(btn, 'جاري الخروج...');
    try { await Tico.api('logout', { method: 'POST' }); } catch(e) {}
    try { localStorage.clear(); } catch(e) {}
    window.location.replace('/login');
  }

  document.addEventListener('DOMContentLoaded', function() {
    var btn = document.getElementById('logoutConfirmBtn');
    if (btn) btn.addEventListener('click', confirmLogout);
  });

  /* ==================== Form submissions ==================== */
  document.addEventListener('DOMContentLoaded', function() {
    var cuForm = document.getElementById('changeUsernameForm');
    if (cuForm) {
      cuForm.addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = document.getElementById('changeUsernameSubmitBtn');
        var nv = document.getElementById('newUsername').value.trim();
        var pw = document.getElementById('usernameCurrentPassword').value;
        if (Tico.accountSec && Tico.accountSec.isLocked()) return;
        if (!nv || !pw) { Tico.toast('error', 'الحقول مطلوبة'); return; }
        if (nv.indexOf('@') !== -1 || nv.indexOf('.') !== -1) { Tico.toast('error', 'لا يمكن استخدام البريد كاسم مستخدم'); return; }
        if (nv.length < 3) { Tico.toast('error', '3 أحرف على الأقل'); return; }
        var rules = validateUsernameLocal(nv);
        for (var i = 0; i < rules.length; i++) {
          if (rules[i].state !== 'success') {
            Tico.toast('error', 'اسم المستخدم لا يستوفي جميع الشروط');
            return;
          }
        }
        Tico.setBtnLoading(btn, 'جاري...');
        try {
          var data = await Tico.api('update-user', { method: 'POST', body: { action: 'update_username', current_password: pw, new_username: nv } });
          if (data.user && data.user.username) {
            Tico.state.user.username = data.user.username;
            try { localStorage.setItem('user', JSON.stringify(Tico.state.user)); } catch(e) {}
            Tico.updateUserUI();
          }
          Tico.toast('success', 'تم تحديث اسم المستخدم. أرسلنا تأكيداً إلى بريدك.');
          Tico.modal.close('changeUsernameModal');
          Tico.loadSettingsPage();
        } catch(err) {
          Tico.resetBtn(btn, 'تحديث', 'save');
          var handled = Tico.accountSec && Tico.accountSec.handleError(err, 'username');
          if (!handled) Tico.toast('error', err.message || 'فشل');
        }
      });
    }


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
          await Tico.api('update-user', { method: 'POST', body: { action: 'delete_account', current_password: pw, confirmation: cf } });
          Tico.toast('success', 'تم حذف الحساب');
          try { localStorage.clear(); } catch(e) {}
          setTimeout(function() { window.location.replace('/'); }, 1000);
        } catch(err) { Tico.toast('error', err.message || 'فشل'); Tico.resetBtn(btn); }
      });
    }

    var sidebarLogout = document.getElementById('sidebarLogoutBtn');
    if (sidebarLogout) sidebarLogout.addEventListener('click', function(e) { e.preventDefault(); performLogout(); });
  });
})();