/**
 * 04-modal.js — Modal system (X or ESC only, no overlay click close)
 * - ESC يغلق أعلى نافذة مفتوحة فقط
 * - كل نافذة لها معالج إغلاق خاص (تأكيدات، إعدادات، نقاط...)
 */
(function(){
  'use strict';

  TicoEditor.modal = {
    open: function(id){
      var m = document.getElementById(id);
      if (!m) return;
      if (!document.querySelector('.modal-overlay.open')) {
        TicoEditor.state.modalScrollY = window.scrollY || window.pageYOffset || 0;
        document.body.style.top = '-' + TicoEditor.state.modalScrollY + 'px';
        document.body.classList.add('modal-open');
      }
      m.classList.add('open');
      TicoEditor.refreshIcons();
    },
    close: function(id){
      var m = document.getElementById(id);
      if (!m) return;
      m.classList.remove('open');
      if (!document.querySelector('.modal-overlay.open')) {
        document.body.classList.remove('modal-open');
        document.body.style.top = '';
        window.scrollTo(0, TicoEditor.state.modalScrollY);
      }
      var active = document.activeElement;
      if (active && typeof active.blur === 'function' && m.contains(active)) active.blur();
    },
    closeAll: function(){
      TicoEditor.$$('.modal-overlay.open').forEach(function(m){ m.classList.remove('open'); });
      document.body.classList.remove('modal-open');
      document.body.style.top = '';
      window.scrollTo(0, TicoEditor.state.modalScrollY);
    },
    isOpen: function(id){
      var m = document.getElementById(id);
      return !!(m && m.classList.contains('open'));
    }
  };

  function getHandlers(){
    return {
      settingsModal: TicoEditor.settings && TicoEditor.settings.requestClose,
      exportModal: TicoEditor.exportMod && TicoEditor.exportMod.closeModal,
      buildOverlay: TicoEditor.exportMod && TicoEditor.exportMod.closeBuildWindow,
      buildConfirmOverlay: TicoEditor.exportMod && TicoEditor.exportMod.cancelBuildConfirm,
      noPointsOverlay: TicoEditor.exportMod && TicoEditor.exportMod.closeNoPoints,
      pointsModal: TicoEditor.points && TicoEditor.points.closeModal,
      settingsLeaveOverlay: TicoEditor.settings && TicoEditor.settings.dismissLeaveWarning,
      searchModal: TicoEditor.searchMod && TicoEditor.searchMod.closeSearchModal,
      replaceModal: TicoEditor.searchMod && TicoEditor.searchMod.closeReplaceModal,
      deviceCustomModal: TicoEditor.preview && TicoEditor.preview.closeDeviceCustomModal,
      confirmClearOverlay: TicoEditor.filesUI && TicoEditor.filesUI.hideClearConfirmModal,
      unsavedWarningOverlay: TicoEditor.filesUI && TicoEditor.filesUI.hideUnsavedWarning,
      saveModeOverlay: TicoEditor.filesUI && TicoEditor.filesUI.cancelSaveModeDialog
    };
  }

  function installGuard(){
    document.querySelectorAll('.modal-overlay').forEach(function(overlay){
      overlay.addEventListener('click', function(e){
        if (e.target === overlay) { e.preventDefault(); e.stopPropagation(); return false; }
      }, true);
      overlay.addEventListener('touchend', function(e){
        if (e.target === overlay) { e.preventDefault(); e.stopPropagation(); return false; }
      }, { passive: false, capture: true });
      var panel = overlay.querySelector('.modal-container, .build-panel');
      if (panel) {
        panel.addEventListener('click', function(e){ e.stopPropagation(); });
      }
    });

    document.addEventListener('keydown', function(e){
      if (e.key !== 'Escape') return;

      var opens = document.querySelectorAll('.modal-overlay.open');
      if (opens.length) {
        // أعلى نافذة = آخر نافذة مفتوحة في ترتيب الـ DOM
        var top = opens[opens.length - 1];
        var handler = getHandlers()[top.id];
        if (typeof handler === 'function') handler();
        else TicoEditor.modal.close(top.id);
        e.preventDefault();
        return;
      }

      // ESC also closes find/replace bars
      var findBar = document.getElementById('editorFindBar');
      var replaceBar = document.getElementById('editorReplaceBar');
      if (findBar && findBar.classList.contains('show') && TicoEditor.searchMod) {
        TicoEditor.searchMod.closeFindBar(); e.preventDefault(); return;
      }
      if (replaceBar && replaceBar.classList.contains('show') && TicoEditor.searchMod) {
        TicoEditor.searchMod.closeReplaceBar(); e.preventDefault(); return;
      }

      // ESC: أغلق الطرفية الموسّعة، ثم الشاشة الكاملة
      if (TicoEditor.preview && TicoEditor.preview.console && TicoEditor.preview.console.isExpanded()) {
        TicoEditor.preview.console.setExpanded(false); e.preventDefault(); return;
      }
      var wrapper = document.getElementById('editorWrapper');
      if (!wrapper) return;
      if (wrapper.classList.contains('preview-fullscreen-mode') && TicoEditor.preview) {
        TicoEditor.preview.togglePreviewFullscreen(); e.preventDefault();
      } else if (wrapper.classList.contains('editor-fullscreen-mode') && TicoEditor.preview) {
        TicoEditor.preview.toggleEditorFullscreen(); e.preventDefault();
      }
    });
  }

  TicoEditor.modal.init = function(){
    installGuard();
    console.log('[TicoEditor] 04-modal loaded');
  };
})();