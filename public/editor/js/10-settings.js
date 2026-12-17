/**
 * 10-settings.js — نافذة الإعدادات + حفظ التفضيلات
 *
 * Stage 2:
 *  - تنبيه عند إغلاق الإعدادات مع تعديلات غير محفوظة (X / ESC / إغلاق الصفحة)
 *    بخيارين: "حفظ الخيارات والخروج" و"الخروج دون حفظ الإعدادات"
 *  - خيار "سؤال في كل مرة" في نمط الحفظ (القيمة unspecified — مطابق للوحة التحكم)
 *  - الحفاظ على باقي التفضيلات (numberFormat, theme ...) عند الحفظ
 *  - فحص نجاح الخادم فعلياً قبل إظهار "تم الحفظ"
 */
(function(){
  'use strict';

  var PRESET_INTERVALS = ['60', '180', '300', '600', '1800', '3600', '7200'];

  function el(id){ return document.getElementById(id); }

  TicoEditor.settings = {
    isSaving: false,

    init: function(){
      var S = TicoEditor.settings;
      var settingsBtn = el('settingsBtn');
      var closeBtn = el('settingsModalClose');
      var saveBtn = el('settingsSaveBtn');
      var fontSizeSlider = el('fontSizeSlider');
      var saveIntervalSelect = el('saveIntervalSelect');
      var customSaveInterval = el('customSaveInterval');
      var autoSaveToggle = el('autoSaveToggle');
      var autoSaveNotifyToggle = el('autoSaveNotifyToggle');
      var saveModeSelect = el('saveModeSelect');

      if (settingsBtn) settingsBtn.addEventListener('click', S.openModal);
      if (closeBtn) closeBtn.addEventListener('click', S.requestClose);
      if (saveBtn) saveBtn.addEventListener('click', function(){ S.saveToDB(false); });

      if (fontSizeSlider) fontSizeSlider.addEventListener('input', function(){
        var size = parseInt(this.value, 10) || 14;
        S.updateFontSizeUI(size);
        TicoEditor.editor.setFontSize(size);
        S.trackChanges();
      });

      if (saveIntervalSelect) saveIntervalSelect.addEventListener('change', function(){
        S.syncCustomVisibility();
        S.trackChanges();
      });
      if (customSaveInterval) customSaveInterval.addEventListener('input', S.trackChanges);
      if (saveModeSelect) saveModeSelect.addEventListener('change', S.trackChanges);

      if (autoSaveToggle) autoSaveToggle.addEventListener('change', function(){
        S.applyAutoSaveDependentState(this.checked);
        S.trackChanges();
      });
      if (autoSaveNotifyToggle) autoSaveNotifyToggle.addEventListener('change', S.trackChanges);

      // نافذة تأكيد المغادرة
      var leaveSave = el('settingsLeaveSave');
      var leaveDiscard = el('settingsLeaveDiscard');
      var leaveClose = el('settingsLeaveClose');
      if (leaveSave) leaveSave.addEventListener('click', function(){
        TicoEditor.modal.close('settingsLeaveOverlay');
        S.saveToDB(true);
      });
      if (leaveDiscard) leaveDiscard.addEventListener('click', function(){
        TicoEditor.modal.close('settingsLeaveOverlay');
        S.closeModal();
      });
      if (leaveClose) leaveClose.addEventListener('click', S.dismissLeaveWarning);

      // إغلاق الصفحة مباشرة من المتصفح أثناء وجود تعديلات إعدادات غير محفوظة
      window.addEventListener('beforeunload', function(e){
        if (TicoEditor.state.isClosingIntentionally) return;
        if (TicoEditor.modal.isOpen('settingsModal') && S.hasChanges()) {
          e.preventDefault();
          e.returnValue = '';
          return '';
        }
      });

      // Fill "about"
      var aboutV = el('aboutVersionText');
      var aboutC = el('aboutCompanyText');
      if (aboutV) aboutV.textContent = TicoEditor.const.VERSION_LABEL;
      if (aboutC) aboutC.textContent = TicoEditor.const.COMPANY_NAME;
    },

    /* ===================== قراءة الواجهة ===================== */
    readUI: function(){
      var select = el('saveIntervalSelect');
      var custom = el('customSaveInterval');
      var interval = 60;
      if (select) {
        if (select.value === 'custom') {
          var cv = custom ? parseInt(custom.value, 10) : NaN;
          interval = isNaN(cv) ? 0 : cv; // 0 = قيمة غير صالحة (يُتحقق منها عند الحفظ)
        } else {
          interval = parseInt(select.value, 10) || 60;
        }
      }
      var slider = el('fontSizeSlider');
      var autoSave = el('autoSaveToggle');
      var notify = el('autoSaveNotifyToggle');
      var mode = el('saveModeSelect');
      return {
        theme: TicoEditor.state.preferences.theme || 'system',
        numberFormat: TicoEditor.state.preferences.numberFormat || 'western',
        fontSize: slider ? (parseInt(slider.value, 10) || 14) : 14,
        autoSave: autoSave ? autoSave.checked : true,
        saveInterval: interval,
        saveMode: mode ? mode.value : 'unspecified',
        autoSaveNotify: notify ? notify.checked : true
      };
    },

    trackChanges: function(){
      TicoEditor.state.draftPreferences = TicoEditor.settings.readUI();
    },

    hasChanges: function(){
      if (!TicoEditor.state.savedPreferencesSnapshot) return false;
      return TicoEditor.hasUnsavedPreferenceChanges();
    },

    /* ===================== فتح / إغلاق ===================== */
    openModal: function(){
      var S = TicoEditor.settings;
      var p = TicoEditor.mergePreferences(TicoEditor.state.preferences);
      TicoEditor.state.savedPreferencesSnapshot = p;
      TicoEditor.state.draftPreferences = Object.assign({}, p);

      var slider = el('fontSizeSlider');
      var autoSaveToggle = el('autoSaveToggle');
      var notifyToggle = el('autoSaveNotifyToggle');
      var intervalSelect = el('saveIntervalSelect');
      var customInput = el('customSaveInterval');
      var modeSelect = el('saveModeSelect');

      if (slider) slider.value = p.fontSize;
      S.updateFontSizeUI(p.fontSize);
      if (autoSaveToggle) autoSaveToggle.checked = !!p.autoSave;
      if (notifyToggle) notifyToggle.checked = !!p.autoSaveNotify;

      if (intervalSelect) {
        var interval = parseInt(p.saveInterval, 10) || 60;
        if (PRESET_INTERVALS.indexOf(String(interval)) !== -1) {
          intervalSelect.value = String(interval);
        } else {
          intervalSelect.value = 'custom';
          if (customInput) customInput.value = interval;
        }
      }
      S.syncCustomVisibility();
      S.applyAutoSaveDependentState(!!p.autoSave);

      if (modeSelect) modeSelect.value = p.saveMode === 'all' || p.saveMode === 'current' ? p.saveMode : 'unspecified';

      TicoEditor.modal.open('settingsModal');
      TicoEditor.refreshIcons();
    },

    /** يُستدعى من زر X ومن ESC */
    requestClose: function(){
      var S = TicoEditor.settings;
      if (S.isSaving) return;
      if (S.hasChanges()) {
        TicoEditor.modal.open('settingsLeaveOverlay');
        return;
      }
      S.closeModal();
    },

    dismissLeaveWarning: function(){
      TicoEditor.modal.close('settingsLeaveOverlay');
    },

    closeModal: function(){
      // إرجاع معاينة الخط للقيمة المحفوظة
      TicoEditor.editor.setFontSize(TicoEditor.state.preferences.fontSize || 14);
      TicoEditor.state.draftPreferences = null;
      TicoEditor.state.savedPreferencesSnapshot = null;
      TicoEditor.modal.close('settingsLeaveOverlay');
      TicoEditor.modal.close('settingsModal');
    },

    /* ===================== واجهة ===================== */
    syncCustomVisibility: function(){
      var select = el('saveIntervalSelect');
      var box = el('customTimeContainer');
      if (box && select) box.style.display = select.value === 'custom' ? 'flex' : 'none';
    },

    applyAutoSaveDependentState: function(enabled){
      var ids = ['autoSaveIntervalGroup', 'customTimeContainer', 'autoSaveNotifyGroup'];
      ids.forEach(function(id){
        var g = el(id);
        if (g) g.classList.toggle('disabled-item', !enabled);
      });
      var select = el('saveIntervalSelect');
      var custom = el('customSaveInterval');
      var notify = el('autoSaveNotifyToggle');
      if (select) select.disabled = !enabled;
      if (custom) custom.disabled = !enabled;
      if (notify) notify.disabled = !enabled;
    },

    updateFontSizeUI: function(size){
      var display = el('fontSizeDisplay');
      var slider = el('fontSizeSlider');
      if (display) display.textContent = size;
      if (slider) slider.value = size;
    },

    /* ===================== الحفظ ===================== */
    saveToDB: async function(closeAfter){
      var S = TicoEditor.settings;
      if (S.isSaving) return;
      var ui = S.readUI();

      if (ui.autoSave && (!ui.saveInterval || ui.saveInterval < 5 || ui.saveInterval > 7200)) {
        TicoEditor.toast('قيمة المؤقت المخصصة يجب أن تكون بين 5 و 7200 ثانية', 'error', 3500);
        return;
      }
      if (!ui.saveInterval || ui.saveInterval < 5) ui.saveInterval = TicoEditor.state.preferences.saveInterval || 60;

      var prevPrefs = TicoEditor.state.preferences;
      // دمج مع الموجود حتى لا نفقد numberFormat وغيرها
      var prefs = Object.assign({}, prevPrefs, ui);

      var btn = el('settingsSaveBtn');
      S.isSaving = true;
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i><span>جاري الحفظ...</span>';
        TicoEditor.refreshIcons();
      }

      TicoEditor.state.preferences = prefs;
      var ok = await S.persistPreferences();

      S.isSaving = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = '<i data-lucide="save"></i><span>حفظ الإعدادات</span>';
        TicoEditor.refreshIcons();
      }

      if (!ok) {
        TicoEditor.state.preferences = prevPrefs; // تراجع — لم يُحفظ فعلياً
        TicoEditor.toast('فشل حفظ الإعدادات. تحقق من اتصالك وحاول مجدداً.', 'error', 4000);
        return;
      }

      TicoEditor.state.saveMode = prefs.saveMode;
      TicoEditor.state.autoSaveNotify = prefs.autoSaveNotify;
      try { localStorage.setItem('userPreferences', JSON.stringify(prefs)); } catch(e){}

      TicoEditor.toast('تم حفظ الإعدادات', 'success');
      TicoEditor.editor.startAutoSaveTimer();
      if (TicoEditor.filesUI) TicoEditor.filesUI.updateSaveUIState();
      S.closeModal();
    },

    persistPreferences: async function(){
      try {
        var res = await fetch(TicoEditor.const.API_PHP_BASE + 'update-preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ preferences: TicoEditor.state.preferences })
        });
        var data = null;
        try { data = await res.json(); } catch(e){}
        return !!(res.ok && data && data.success);
      } catch(e) {
        console.error('persistPreferences:', e);
        return false;
      }
    }
  };

  console.log('[TicoEditor] 10-settings loaded');
})();