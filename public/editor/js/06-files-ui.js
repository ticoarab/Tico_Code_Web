/**
 * 06-files-ui.js — File List, Save UI State, Save Mode Dialog,
 *                  Unsaved Warning, Clear Confirm, Toolbar Actions
 *
 * Stage 2:
 *  - اللصق بدون طلب صلاحيات: حافظة داخلية تلتقط كل نسخ/قص داخل المحرر
 *    (ويُستخدم لصق النظام فقط إذا كانت الصلاحية ممنوحة مسبقاً — لا نوافذ إذن أبداً)
 *  - منع الحفظ المزدوج عند Ctrl+S
 *  - استرداد النقاط/إلغاء البناء عند إغلاق الصفحة أثناء بناء جارٍ
 */
(function(){
  'use strict';

  function getSelectedText(view){
    var parts = [];
    view.state.selection.ranges.forEach(function(r){
      if (!r.empty) parts.push(view.state.sliceDoc(r.from, r.to));
    });
    return parts.join('\n');
  }

  TicoEditor.filesUI = {
    init: function(){
      // Clear file button
      var fileClearBtn = document.getElementById('fileClearBtn');
      if (fileClearBtn) fileClearBtn.addEventListener('click', TicoEditor.filesUI.showClearConfirmModal);

      // Confirm clear
      var confirmClearClose = document.getElementById('confirmClearClose');
      var confirmClearConfirm = document.getElementById('confirmClearConfirm');
      if (confirmClearClose) confirmClearClose.addEventListener('click', TicoEditor.filesUI.hideClearConfirmModal);
      if (confirmClearConfirm) confirmClearConfirm.addEventListener('click', TicoEditor.filesUI.executeClearFile);

      // Unsaved warning
      var unsavedClose = document.getElementById('unsavedClose');
      var saveAndCloseBtn = document.getElementById('saveAndCloseBtn');
      var closeAnywayBtn = document.getElementById('closeAnywayBtn');
      if (unsavedClose) unsavedClose.addEventListener('click', TicoEditor.filesUI.hideUnsavedWarning);
      if (saveAndCloseBtn) saveAndCloseBtn.addEventListener('click', TicoEditor.filesUI.performSaveAndClose);
      if (closeAnywayBtn) closeAnywayBtn.addEventListener('click', TicoEditor.filesUI.performCloseAnyway);

      // Save mode dialog
      var saveModeClose = document.getElementById('saveModeClose');
      var saveModeConfirmBtn = document.getElementById('saveModeConfirmBtn');
      if (saveModeClose) saveModeClose.addEventListener('click', TicoEditor.filesUI.cancelSaveModeDialog);
      if (saveModeConfirmBtn) saveModeConfirmBtn.addEventListener('click', function(){
        var sel = document.querySelector('input[name="saveModeChoice"]:checked');
        if (!sel) return;
        var choice = sel.value;
        TicoEditor.filesUI.hideSaveModeDialog();
        if (TicoEditor.state.pendingSaveModeResolve) {
          TicoEditor.state.pendingSaveModeResolve(choice);
          TicoEditor.state.pendingSaveModeResolve = null;
        }
      });

      // Save mode radios — visual selection
      TicoEditor.$$('input[name="saveModeChoice"]').forEach(function(radio){
        radio.addEventListener('change', function(){
          var all = document.getElementById('saveModeOptionAll');
          var current = document.getElementById('saveModeOptionCurrent');
          if (all) all.classList.toggle('selected', this.value === 'all');
          if (current) current.classList.toggle('selected', this.value === 'current');
        });
      });

      // Back button (in header)
      var backBtn = document.getElementById('backBtn');
      if (backBtn) backBtn.addEventListener('click', function(){
        if (TicoEditor.editor.hasAnyUnsaved()) TicoEditor.filesUI.showUnsavedWarning();
        else {
          TicoEditor.state.isClosingIntentionally = true;
          window.location.href = TicoEditor.const.PROJECTS_PAGE_URL;
        }
      });

      // Save button (header)
      var saveBtn = document.getElementById('saveBtn');
      if (saveBtn) saveBtn.addEventListener('click', TicoEditor.editor.saveCurrentFile);

      // Toolbar: undo/redo
      var undoBtn = document.getElementById('undoBtn');
      var redoBtn = document.getElementById('redoBtn');
      if (undoBtn) undoBtn.addEventListener('click', function(){
        if (!TicoEditor.editor.view) return;
        TicoEditor.editor.focus();
        try { window.CodeMirrorLib.undo(TicoEditor.editor.view); } catch(e){}
      });
      if (redoBtn) redoBtn.addEventListener('click', function(){
        if (!TicoEditor.editor.view) return;
        TicoEditor.editor.focus();
        try { window.CodeMirrorLib.redo(TicoEditor.editor.view); } catch(e){}
      });

      // Cut / Copy / Paste
      var cutBtn = document.getElementById('cutBtn');
      var copyBtn = document.getElementById('copyBtn');
      var pasteBtn = document.getElementById('pasteBtn');
      if (cutBtn) cutBtn.addEventListener('click', TicoEditor.filesUI.handleCut);
      if (copyBtn) copyBtn.addEventListener('click', TicoEditor.filesUI.handleCopy);
      if (pasteBtn) pasteBtn.addEventListener('click', TicoEditor.filesUI.handlePaste);

      // التقاط النسخ/القص الأصلي (Ctrl+C / Ctrl+X / قائمة الهاتف) للحافظة الداخلية
      ['copy', 'cut'].forEach(function(evName){
        document.addEventListener(evName, function(e){
          var view = TicoEditor.editor.view;
          if (!view || !e.target || !e.target.closest || !e.target.closest('.cm-editor')) return;
          var text = getSelectedText(view);
          if (text) TicoEditor.setInternalClipboard(text);
        }, true);
      });

      // Zoom buttons
      var zoomInBtn = document.getElementById('zoomInBtn');
      var zoomOutBtn = document.getElementById('zoomOutBtn');
      function zoomTo(size){
        if (size > 28) size = 28;
        if (size < 12) size = 12;
        TicoEditor.editor.setFontSize(size);
        TicoEditor.state.preferences.fontSize = size;
        if (TicoEditor.settings) TicoEditor.settings.updateFontSizeUI(size);
        if (TicoEditor.settings) TicoEditor.settings.persistPreferences();
      }
      if (zoomInBtn) zoomInBtn.addEventListener('click', function(){
        zoomTo((TicoEditor.state.preferences.fontSize || 14) + 1);
      });
      if (zoomOutBtn) zoomOutBtn.addEventListener('click', function(){
        zoomTo((TicoEditor.state.preferences.fontSize || 14) - 1);
      });

      // Ctrl+S global (يتجاهل ما عالجه المحرر مسبقاً لمنع الحفظ المزدوج)
      document.addEventListener('keydown', function(e){
        var ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && (e.key === 's' || e.key === 'S')) {
          e.preventDefault();
          if (e.__ticoHandled) return; // عالجه المحرر مسبقاً
          if (document.querySelector('.modal-overlay.open')) return;
          TicoEditor.editor.saveCurrentFile();
          return;
        }
        if (ctrl && (e.key === '=' || e.key === '+')) {
          var t = document.activeElement;
          var isInput = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
          if (!isInput) { e.preventDefault(); zoomInBtn && zoomInBtn.click(); }
        }
        if (ctrl && e.key === '-') {
          var t2 = document.activeElement;
          var isInput2 = t2 && (t2.tagName === 'INPUT' || t2.tagName === 'TEXTAREA' || t2.isContentEditable);
          if (!isInput2) { e.preventDefault(); zoomOutBtn && zoomOutBtn.click(); }
        }
      });

      // beforeunload
      window.addEventListener('beforeunload', function(e){
        if (TicoEditor.state.isClosingIntentionally) return;
        if (TicoEditor.state.isBuilding) {
          // إلغاء البناء + استرداد النقاط حتى لا يخسرها المستخدم
          if (TicoEditor.state.currentTaskId) {
            try { navigator.sendBeacon(TicoEditor.const.API_BASE_URL + 'build/cancel/' + TicoEditor.state.currentTaskId); } catch(err){}
          }
          if (TicoEditor.exportMod && TicoEditor.exportMod.getPendingSpendId) {
            var sid = TicoEditor.exportMod.getPendingSpendId();
            if (sid) TicoEditor.points.refundBeacon(sid);
          }
        }
        if (TicoEditor.editor.hasAnyUnsaved()) {
          e.preventDefault();
          e.returnValue = '';
          return '';
        }
      });
    },

    /* ===================== RENDER FILE LIST ===================== */
    renderFileList: function(){
      var list = document.getElementById('fileList');
      if (!list) return;
      var keys = Object.keys(TicoEditor.state.files);
      if (keys.length === 0) {
        list.innerHTML = '<li style="color:var(--text-muted);padding:14px 16px;justify-content:center;font-weight:600;">لا توجد ملفات</li>';
        TicoEditor.refreshIcons();
        return;
      }
      var frag = document.createDocumentFragment();
      keys.forEach(function(filename){
        var li = document.createElement('li');
        li.dataset.file = filename;
        if (filename === TicoEditor.state.currentFile) li.classList.add('active');
        var isUnsaved = !!TicoEditor.state.unsavedFiles[filename];
        li.innerHTML =
          '<span class="file-icon"><i data-lucide="' + TicoEditor.getFileIconName(filename) + '"></i></span>' +
          '<span class="file-name">' + TicoEditor.escapeHtml(filename) + '</span>' +
          '<span class="file-led ' + (isUnsaved ? 'unsaved' : '') + '" title="' + (isUnsaved ? 'تعديلات غير محفوظة' : '') + '"></span>';
        li.addEventListener('click', function(){
          TicoEditor.editor.openFile(this.dataset.file, false, true);
        });
        frag.appendChild(li);
      });
      list.innerHTML = '';
      list.appendChild(frag);
      TicoEditor.refreshIcons();
    },

    updateFileLedInList: function(filename){
      var list = document.getElementById('fileList');
      if (!list) return;
      var li = Array.from(list.querySelectorAll('li[data-file]')).find(function(el){ return el.dataset.file === filename; });
      if (!li) return;
      var led = li.querySelector('.file-led');
      if (!led) return;
      if (TicoEditor.state.unsavedFiles[filename]) {
        led.classList.add('unsaved');
        led.title = 'تعديلات غير محفوظة';
      } else {
        led.classList.remove('unsaved');
        led.title = '';
      }
    },

    updateSaveUIState: function(){
      var saveBtn = document.getElementById('saveBtn');
      var currentLed = document.getElementById('currentFileLed');
      if (!saveBtn) return;
      var hasAny = TicoEditor.editor.hasAnyUnsaved();
      var currentUnsaved = !!TicoEditor.state.unsavedFiles[TicoEditor.state.currentFile];
      var enable;
      // "حفظ الكل" و"سؤال في كل مرة" يعتمدان على وجود أي تعديل؛ "الملف المفتوح" على الملف الحالي
      if (TicoEditor.state.saveMode === 'current') enable = currentUnsaved;
      else enable = hasAny;

      if (enable) {
        saveBtn.disabled = false;
        saveBtn.classList.add('save-warning');
        saveBtn.title = TicoEditor.state.saveMode === 'all'
          ? 'حفظ الكل (' + TicoEditor.convertDigits(Object.keys(TicoEditor.state.unsavedFiles).length) + ' ملف)'
          : 'حفظ (Ctrl+S)';
      } else {
        saveBtn.disabled = true;
        saveBtn.classList.remove('save-warning');
        saveBtn.title = 'لا توجد تغييرات للحفظ';
      }

      if (currentLed) {
        if (currentUnsaved) {
          currentLed.classList.add('unsaved');
          currentLed.title = 'هذا الملف به تعديلات غير محفوظة';
        } else {
          currentLed.classList.remove('unsaved');
          currentLed.title = 'لا توجد تعديلات غير محفوظة';
        }
      }
    },

    highlightNavTab: function(filename){
      var nav = document.getElementById('bottomNavEditor');
      if (!nav) return;
      var ext = filename.split('.').pop().toLowerCase();
      var tab = 'html';
      if (ext === 'css') tab = 'css';
      else if (ext === 'js') tab = 'js';
      nav.querySelectorAll('.nav-item').forEach(function(item){
        item.classList.toggle('active', item.dataset.tab === tab);
      });
      if (window.innerWidth <= 900) {
        var activeTab = nav.querySelector('.nav-item.active');
        var main = document.getElementById('editorMain');
        if (activeTab && activeTab.dataset.tab === 'preview') main.classList.add('preview-mode');
        else main.classList.remove('preview-mode');
      }
    },

    /* ===================== SAVE MODE DIALOG ===================== */
    showSaveModeDialog: function(){
      return new Promise(function(resolve){
        // إن كان هناك حوار معلّق، أنهِه أولاً
        if (TicoEditor.state.pendingSaveModeResolve) {
          try { TicoEditor.state.pendingSaveModeResolve(null); } catch(e){}
        }
        TicoEditor.state.pendingSaveModeResolve = resolve;
        var all = document.getElementById('saveModeOptionAll');
        var current = document.getElementById('saveModeOptionCurrent');
        var remember = document.getElementById('rememberSaveChoice');
        if (all) all.classList.remove('selected');
        if (current) current.classList.add('selected');
        var radio = document.querySelector('input[name="saveModeChoice"][value="current"]');
        if (radio) radio.checked = true;
        if (remember) remember.checked = true;
        TicoEditor.modal.open('saveModeOverlay');
      });
    },

    hideSaveModeDialog: function(){
      TicoEditor.modal.close('saveModeOverlay');
    },

    cancelSaveModeDialog: function(){
      TicoEditor.filesUI.hideSaveModeDialog();
      if (TicoEditor.state.pendingSaveModeResolve) {
        TicoEditor.state.pendingSaveModeResolve(null);
        TicoEditor.state.pendingSaveModeResolve = null;
      }
    },

    /* ===================== UNSAVED WARNING ===================== */
    showUnsavedWarning: function(){
      var list = TicoEditor.editor.getUnsavedNames();
      if (list.length === 0) return false;
      var el = document.getElementById('unsavedFilesList');
      if (el) {
        el.innerHTML = list.map(function(f){
          return '<span class="unsaved-file-tag">' + TicoEditor.escapeHtml(f) + '</span>';
        }).join('');
      }
      TicoEditor.modal.open('unsavedWarningOverlay');
      return true;
    },

    hideUnsavedWarning: function(){
      TicoEditor.modal.close('unsavedWarningOverlay');
    },

    performSaveAndClose: async function(){
      var btn = document.getElementById('saveAndCloseBtn');
      if (btn) btn.disabled = true;
      var ok = await TicoEditor.editor.saveAllUnsaved(false);
      if (btn) btn.disabled = false;
      if (!ok) {
        // لا نغادر إذا فشل الحفظ — حتى لا يضيع عمل المستخدم
        TicoEditor.toast('تعذر حفظ بعض الملفات. لم تتم المغادرة.', 'error', 4000);
        return;
      }
      TicoEditor.filesUI.hideUnsavedWarning();
      TicoEditor.state.isClosingIntentionally = true;
      window.location.href = TicoEditor.const.PROJECTS_PAGE_URL;
    },

    performCloseAnyway: function(){
      TicoEditor.filesUI.hideUnsavedWarning();
      TicoEditor.state.isClosingIntentionally = true;
      window.location.href = TicoEditor.const.PROJECTS_PAGE_URL;
    },

    /* ===================== CLEAR FILE ===================== */
    showClearConfirmModal: function(){
      var file = TicoEditor.state.currentFile;
      if (!file) return;
      var nameEl = document.getElementById('confirmClearFileName');
      if (nameEl) nameEl.textContent = file;
      TicoEditor.state.pendingClearFile = file;
      TicoEditor.modal.open('confirmClearOverlay');
    },

    hideClearConfirmModal: function(){
      TicoEditor.modal.close('confirmClearOverlay');
      TicoEditor.state.pendingClearFile = null;
    },

    executeClearFile: function(){
      var file = TicoEditor.state.pendingClearFile;
      if (!file) return;
      TicoEditor.state.files[file] = '';
      if (file === TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.editor.view.dispatch({
          changes: { from: 0, to: TicoEditor.editor.view.state.doc.length, insert: '' }
        });
      }
      TicoEditor.editor.refreshDirtyState(file);
      TicoEditor.toast('تم إفراغ محتوى "' + file + '"', 'success');
      TicoEditor.filesUI.hideClearConfirmModal();
    },

    /* ===================== CUT / COPY / PASTE ===================== */
    handleCut: async function(){
      var view = TicoEditor.editor.view;
      if (!view) return;
      var text = getSelectedText(view);
      if (!text) { TicoEditor.toast('لا يوجد نص محدد للقص', 'info'); return; }
      var ok = await TicoEditor.copyText(text);
      TicoEditor.setInternalClipboard(text); // حتى لو رفض النظام النسخ، يعمل اللصق داخل المحرر
      var changes = [];
      view.state.selection.ranges.forEach(function(r){
        if (!r.empty) changes.push({ from: r.from, to: r.to, insert: '' });
      });
      view.dispatch({ changes: changes });
      TicoEditor.toast(ok ? 'تم القص' : 'تم القص (للصق داخل المحرر)', 'success');
    },

    handleCopy: async function(){
      var view = TicoEditor.editor.view;
      if (!view) return;
      var text = getSelectedText(view);
      if (!text) { TicoEditor.toast('لا يوجد نص محدد للنسخ', 'info'); return; }
      var ok = await TicoEditor.copyText(text);
      TicoEditor.setInternalClipboard(text);
      TicoEditor.toast(ok ? 'تم النسخ' : 'تم النسخ (للصق داخل المحرر)', 'success');
    },

    /**
     * لصق بدون طلب صلاحيات:
     *  1) إن كانت صلاحية قراءة الحافظة ممنوحة مسبقاً → نستخدم حافظة النظام (بدون أي نافذة)
     *  2) وإلا نلصق آخر نص نُسخ/قُص داخل المحرر (الحافظة الداخلية)
     *  3) إن لم يوجد: نرشد المستخدم للصق الأصلي (Ctrl+V / ضغطة مطولة) — ولا نطلب إذناً أبداً
     */
    handlePaste: async function(){
      var view = TicoEditor.editor.view;
      if (!view) return;
      TicoEditor.editor.focus();

      var text = '';
      try {
        if (navigator.permissions && navigator.permissions.query && navigator.clipboard && navigator.clipboard.readText) {
          var st = await navigator.permissions.query({ name: 'clipboard-read' });
          if (st && st.state === 'granted') text = await navigator.clipboard.readText();
        }
      } catch(e) { text = ''; }

      if (!text) text = TicoEditor.getInternalClipboard();

      if (!text) {
        TicoEditor.toast('لا يوجد نص منسوخ داخل المحرر. للصق من خارجه استخدم Ctrl+V أو اضغط مطولاً داخل الكود.', 'info', 4500);
        return;
      }

      var changes = [];
      var lastPos = 0;
      view.state.selection.ranges.forEach(function(r){
        changes.push({ from: r.from, to: r.to, insert: text });
        lastPos = r.from + text.length;
      });
      var spec = { changes: changes, scrollIntoView: true };
      if (changes.length === 1) spec.selection = { anchor: lastPos };
      view.dispatch(spec);
      TicoEditor.toast('تم اللصق', 'success', 1600);
    }
  };

  console.log('[TicoEditor] 06-files-ui loaded');
})();