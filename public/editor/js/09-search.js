/**
 * 09-search.js — Search & Replace (Modal + Find/Replace Bars)
 */
(function(){
  'use strict';

  TicoEditor.searchMod = {
    init: function(){
      var searchBtn = document.getElementById('searchBtn');
      var replaceBtn = document.getElementById('replaceBtn');
      var searchClose = document.getElementById('searchModalClose');
      var searchDo = document.getElementById('searchModalDoBtn');
      var searchInput = document.getElementById('searchModalInput');
      var replaceClose = document.getElementById('replaceModalClose');
      var replaceOne = document.getElementById('replaceModalOneBtn');
      var replaceAll = document.getElementById('replaceModalAllBtn');
      var replaceFind = document.getElementById('replaceModalFind');
      var replaceWith = document.getElementById('replaceModalWith');

      var findBarClose = document.getElementById('editorFindClose');
      var findBarNext = document.getElementById('editorFindNext');
      var findBarPrev = document.getElementById('editorFindPrev');
      var replaceBarClose = document.getElementById('editorReplaceClose');
      var replaceBarOne = document.getElementById('editorReplaceOne');
      var replaceBarAll = document.getElementById('editorReplaceAll');
      var replaceBarNext = document.getElementById('editorReplaceNext');
      var replaceBarPrev = document.getElementById('editorReplacePrev');

      if (searchBtn) searchBtn.addEventListener('click', TicoEditor.searchMod.openSearchModal);
      if (replaceBtn) replaceBtn.addEventListener('click', TicoEditor.searchMod.openReplaceModal);
      if (searchClose) searchClose.addEventListener('click', TicoEditor.searchMod.closeSearchModal);
      if (searchDo) searchDo.addEventListener('click', TicoEditor.searchMod.executeSearchFromModal);
      if (searchInput) searchInput.addEventListener('keydown', function(e){ if (e.key === 'Enter') TicoEditor.searchMod.executeSearchFromModal(); });

      if (replaceClose) replaceClose.addEventListener('click', TicoEditor.searchMod.closeReplaceModal);
      if (replaceOne) replaceOne.addEventListener('click', TicoEditor.searchMod.executeReplaceFromModal);
      if (replaceAll) replaceAll.addEventListener('click', TicoEditor.searchMod.executeReplaceAllFromModal);
      if (replaceFind) replaceFind.addEventListener('keydown', function(e){ if (e.key === 'Enter') TicoEditor.searchMod.executeReplaceFromModal(); });
      if (replaceWith) replaceWith.addEventListener('keydown', function(e){ if (e.key === 'Enter') TicoEditor.searchMod.executeReplaceFromModal(); });

      if (findBarClose) findBarClose.addEventListener('click', TicoEditor.searchMod.closeFindBar);
      if (findBarNext) findBarNext.addEventListener('click', TicoEditor.searchMod.executeFindNext);
      if (findBarPrev) findBarPrev.addEventListener('click', TicoEditor.searchMod.executeFindPrev);
      if (replaceBarClose) replaceBarClose.addEventListener('click', TicoEditor.searchMod.closeReplaceBar);
      if (replaceBarOne) replaceBarOne.addEventListener('click', TicoEditor.searchMod.executeReplaceNext);
      if (replaceBarAll) replaceBarAll.addEventListener('click', TicoEditor.searchMod.executeReplaceAllInline);
      if (replaceBarNext) replaceBarNext.addEventListener('click', TicoEditor.searchMod.executeReplaceFindNext);
      if (replaceBarPrev) replaceBarPrev.addEventListener('click', TicoEditor.searchMod.executeReplaceFindPrev);

      // Global Ctrl+F, Ctrl+H
      document.addEventListener('keydown', function(e){
        var ctrl = e.ctrlKey || e.metaKey;
        if (ctrl && e.key === 'f') { e.preventDefault(); TicoEditor.searchMod.openSearchModal(); }
        if (ctrl && e.key === 'h') { e.preventDefault(); TicoEditor.searchMod.openReplaceModal(); }
      });
    },

    /* ===================== MODALS ===================== */
    openSearchModal: function(){
      if (!TicoEditor.editor.view) return;
      TicoEditor.editor.blur();
      var inp = document.getElementById('searchModalInput');
      var cs = document.getElementById('searchCaseSensitive');
      var box = document.getElementById('searchStatusBox');
      var badge = document.getElementById('searchCountBadge');
      if (inp) inp.value = TicoEditor.state.activeSearchTerm || '';
      if (cs) cs.checked = TicoEditor.state.activeSearchCaseSensitive;
      if (box) box.classList.remove('show', 'loading', 'success', 'empty');
      if (badge) badge.style.display = 'none';
      TicoEditor.modal.open('searchModal');
      setTimeout(function(){ if (inp) { inp.focus(); inp.select(); } }, 200);
    },

    closeSearchModal: function(){
      TicoEditor.modal.close('searchModal');
      var box = document.getElementById('searchStatusBox');
      if (box) box.classList.remove('loading');
    },

    openReplaceModal: function(){
      if (!TicoEditor.editor.view) return;
      TicoEditor.editor.blur();
      var f = document.getElementById('replaceModalFind');
      var w = document.getElementById('replaceModalWith');
      var cs = document.getElementById('replaceCaseSensitive');
      var box = document.getElementById('replaceStatusBox');
      var badge = document.getElementById('replaceCountBadge');
      if (f) f.value = TicoEditor.state.activeReplaceFind || '';
      if (w) w.value = TicoEditor.state.activeReplaceWith || '';
      if (cs) cs.checked = TicoEditor.state.activeReplaceCaseSensitive;
      if (box) box.classList.remove('show', 'loading', 'success', 'empty');
      if (badge) badge.style.display = 'none';
      TicoEditor.modal.open('replaceModal');
      setTimeout(function(){ if (f) { f.focus(); f.select(); } }, 200);
    },

    closeReplaceModal: function(){
      TicoEditor.modal.close('replaceModal');
      var box = document.getElementById('replaceStatusBox');
      if (box) box.classList.remove('loading');
    },

    /* ===================== QUERY BUILDERS ===================== */
    buildSearchQuery: function(){
      return new window.CodeMirrorLib.SearchQuery({
        search: TicoEditor.state.activeSearchTerm,
        caseSensitive: TicoEditor.state.activeSearchCaseSensitive,
        wholeWord: false, literal: true, regexp: false, replace: ''
      });
    },

    buildReplaceQuery: function(){
      return new window.CodeMirrorLib.SearchQuery({
        search: TicoEditor.state.activeReplaceFind,
        caseSensitive: TicoEditor.state.activeReplaceCaseSensitive,
        wholeWord: false, literal: true, regexp: false,
        replace: TicoEditor.state.activeReplaceWith
      });
    },

    countMatches: function(term, caseSensitive){
      if (!term || !TicoEditor.editor.view) return 0;
      var doc = TicoEditor.editor.view.state.doc.toString();
      var flags = 'g' + (caseSensitive ? '' : 'i');
      try {
        var escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        var rx = new RegExp(escaped, flags);
        var m = doc.match(rx);
        return m ? m.length : 0;
      } catch(e){ return 0; }
    },

    updateFindCount: function(){
      var el = document.getElementById('editorFindCount');
      if (!el) return;
      if (!TicoEditor.state.activeSearchTerm) { el.textContent = '0 نتيجة'; return; }
      var count = TicoEditor.searchMod.countMatches(TicoEditor.state.activeSearchTerm, TicoEditor.state.activeSearchCaseSensitive);
      el.textContent = count + ' نتيجة';
      el.classList.remove('pulse');
      void el.offsetWidth;
      el.classList.add('pulse');
    },

    /* ===================== STATUS UI ===================== */
    showStatus: function(boxId, iconId, titleId, subId, badgeId, state, title, sub, count){
      var box = document.getElementById(boxId);
      var icon = document.getElementById(iconId);
      var titleEl = document.getElementById(titleId);
      var subEl = document.getElementById(subId);
      var badge = document.getElementById(badgeId);
      if (!box) return;
      box.classList.remove('loading', 'success', 'empty');
      box.classList.add('show', state);
      if (icon) {
        icon.classList.remove('spinner');
        if (state === 'loading') { icon.classList.add('spinner'); icon.innerHTML = '<i data-lucide="loader-2"></i>'; }
        else if (state === 'success') icon.innerHTML = '<i data-lucide="check-circle-2"></i>';
        else if (state === 'empty') icon.innerHTML = '<i data-lucide="search-x"></i>';
      }
      if (titleEl) titleEl.textContent = title;
      if (subEl) subEl.textContent = sub || '';
      if (badge) {
        if (state === 'success' && count !== undefined) {
          badge.textContent = String(count);
          badge.style.display = 'inline-flex';
        } else {
          badge.style.display = 'none';
        }
      }
      TicoEditor.refreshIcons();
    },

    /* ===================== EXECUTE ===================== */
    executeSearchFromModal: function(){
      var input = document.getElementById('searchModalInput');
      var cs = document.getElementById('searchCaseSensitive');
      var term = input ? input.value : '';
      if (!term) { TicoEditor.toast('يرجى إدخال كلمة البحث', 'warning'); return; }

      TicoEditor.searchMod.showStatus('searchStatusBox','searchStatusIcon','searchStatusTitle','searchStatusSub','searchCountBadge','loading','جاري البحث...','يتم فحص الكود الآن');

      setTimeout(function(){
        TicoEditor.state.activeSearchTerm = term;
        TicoEditor.state.activeSearchCaseSensitive = cs ? cs.checked : false;
        var count = TicoEditor.searchMod.countMatches(term, TicoEditor.state.activeSearchCaseSensitive);

        if (count === 0) {
          TicoEditor.searchMod.showStatus('searchStatusBox','searchStatusIcon','searchStatusTitle','searchStatusSub','searchCountBadge','empty','لا توجد أي نتيجة','لم يتم العثور على "' + term + '"');
          return;
        }

        try {
          TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildSearchQuery()) });
          window.CodeMirrorLib.findNext(TicoEditor.editor.view);
        } catch(e){ console.error(e); }

        TicoEditor.searchMod.showStatus('searchStatusBox','searchStatusIcon','searchStatusTitle','searchStatusSub','searchCountBadge','success','تم العثور على ' + count + ' نتيجة','انتقل للشريط بالأسفل', count);
        var rb = document.getElementById('editorReplaceBar');
        var fb = document.getElementById('editorFindBar');
        if (rb) rb.classList.remove('show');
        if (fb) fb.classList.add('show');
        TicoEditor.searchMod.updateFindCount();
        setTimeout(TicoEditor.searchMod.closeSearchModal, 700);
      }, 450);
    },

    executeReplaceFromModal: function(){
      var f = document.getElementById('replaceModalFind');
      var w = document.getElementById('replaceModalWith');
      var cs = document.getElementById('replaceCaseSensitive');
      var find = f ? f.value : '';
      var withTxt = w ? w.value : '';
      if (!find) { TicoEditor.toast('يرجى إدخال الكلمة المطلوب استبدالها', 'warning'); return; }

      TicoEditor.searchMod.showStatus('replaceStatusBox','replaceStatusIcon','replaceStatusTitle','replaceStatusSub','replaceCountBadge','loading','جاري التحقق...','يتم فحص الكود الآن');

      setTimeout(function(){
        TicoEditor.state.activeReplaceFind = find;
        TicoEditor.state.activeReplaceWith = withTxt;
        TicoEditor.state.activeReplaceCaseSensitive = cs ? cs.checked : false;
        var count = TicoEditor.searchMod.countMatches(find, TicoEditor.state.activeReplaceCaseSensitive);

        if (count === 0) {
          TicoEditor.searchMod.showStatus('replaceStatusBox','replaceStatusIcon','replaceStatusTitle','replaceStatusSub','replaceCountBadge','empty','لا توجد كلمات مطابقة','لم يتم العثور على "' + find + '"');
          return;
        }

        try {
          TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildReplaceQuery()) });
          window.CodeMirrorLib.findNext(TicoEditor.editor.view);
        } catch(e){ console.error(e); }

        TicoEditor.searchMod.showStatus('replaceStatusBox','replaceStatusIcon','replaceStatusTitle','replaceStatusSub','replaceCountBadge','success','تم العثور على ' + count + ' مطابقة','انتقل للشريط بالأسفل', count);
        var fb = document.getElementById('editorFindBar');
        var rb = document.getElementById('editorReplaceBar');
        if (fb) fb.classList.remove('show');
        if (rb) rb.classList.add('show');
        setTimeout(TicoEditor.searchMod.closeReplaceModal, 700);
      }, 450);
    },

    executeReplaceAllFromModal: function(){
      var f = document.getElementById('replaceModalFind');
      var w = document.getElementById('replaceModalWith');
      var cs = document.getElementById('replaceCaseSensitive');
      var find = f ? f.value : '';
      var withTxt = w ? w.value : '';
      if (!find) { TicoEditor.toast('يرجى إدخال الكلمة المطلوب استبدالها', 'warning'); return; }

      TicoEditor.searchMod.showStatus('replaceStatusBox','replaceStatusIcon','replaceStatusTitle','replaceStatusSub','replaceCountBadge','loading','جاري التحقق...','يتم فحص الكود الآن');

      setTimeout(function(){
        TicoEditor.state.activeReplaceFind = find;
        TicoEditor.state.activeReplaceWith = withTxt;
        TicoEditor.state.activeReplaceCaseSensitive = cs ? cs.checked : false;
        var count = TicoEditor.searchMod.countMatches(find, TicoEditor.state.activeReplaceCaseSensitive);

        if (count === 0) {
          TicoEditor.searchMod.showStatus('replaceStatusBox','replaceStatusIcon','replaceStatusTitle','replaceStatusSub','replaceCountBadge','empty','لا توجد كلمات مطابقة','لم يتم العثور على "' + find + '"');
          return;
        }

        try {
          TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildReplaceQuery()) });
          window.CodeMirrorLib.replaceAll(TicoEditor.editor.view);
        } catch(e){ console.error(e); }

        TicoEditor.searchMod.showStatus('replaceStatusBox','replaceStatusIcon','replaceStatusTitle','replaceStatusSub','replaceCountBadge','success','تم استبدال ' + count + ' مطابقة','تم التحديث بنجاح', count);
        var rb = document.getElementById('editorReplaceBar');
        var fb = document.getElementById('editorFindBar');
        if (rb) rb.classList.remove('show');
        if (fb) fb.classList.remove('show');
        setTimeout(TicoEditor.searchMod.closeReplaceModal, 800);
      }, 450);
    },

    /* ===================== FIND BAR ===================== */
    executeFindNext: function(){
      if (!TicoEditor.editor.view || !TicoEditor.state.activeSearchTerm) { TicoEditor.toast('لم يتم تحديد كلمة بحث', 'warning'); return; }
      try {
        TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildSearchQuery()) });
        window.CodeMirrorLib.findNext(TicoEditor.editor.view);
      } catch(e){}
    },

    executeFindPrev: function(){
      if (!TicoEditor.editor.view || !TicoEditor.state.activeSearchTerm) { TicoEditor.toast('لم يتم تحديد كلمة بحث', 'warning'); return; }
      try {
        TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildSearchQuery()) });
        window.CodeMirrorLib.findPrevious(TicoEditor.editor.view);
      } catch(e){}
    },

    closeFindBar: function(){
      var fb = document.getElementById('editorFindBar');
      if (fb) fb.classList.remove('show');
      TicoEditor.state.activeSearchTerm = '';
      if (TicoEditor.editor.view) {
        TicoEditor.editor.view.dispatch({
          effects: window.CodeMirrorLib.setSearchQuery.of(new window.CodeMirrorLib.SearchQuery({
            search:'', caseSensitive:false, wholeWord:false, literal:true, regexp:false, replace:''
          }))
        });
      }
    },

    /* ===================== REPLACE BAR ===================== */
    executeReplaceNext: function(){
      if (!TicoEditor.editor.view || !TicoEditor.state.activeReplaceFind) { TicoEditor.toast('لم يتم تحديد كلمة استبدال', 'warning'); return; }
      try {
        TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildReplaceQuery()) });
        window.CodeMirrorLib.replaceNext(TicoEditor.editor.view);
      } catch(e){}
    },

    executeReplaceAllInline: function(){
      if (!TicoEditor.editor.view || !TicoEditor.state.activeReplaceFind) { TicoEditor.toast('لم يتم تحديد كلمة استبدال', 'warning'); return; }
      try {
        TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildReplaceQuery()) });
        window.CodeMirrorLib.replaceAll(TicoEditor.editor.view);
        var rb = document.getElementById('editorReplaceBar');
        if (rb) rb.classList.remove('show');
        TicoEditor.toast('تم استبدال الكل', 'success');
      } catch(e){}
    },

    executeReplaceFindNext: function(){
      if (!TicoEditor.editor.view || !TicoEditor.state.activeReplaceFind) { TicoEditor.toast('لم يتم تحديد كلمة', 'warning'); return; }
      try {
        TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildReplaceQuery()) });
        window.CodeMirrorLib.findNext(TicoEditor.editor.view);
      } catch(e){}
    },

    executeReplaceFindPrev: function(){
      if (!TicoEditor.editor.view || !TicoEditor.state.activeReplaceFind) { TicoEditor.toast('لم يتم تحديد كلمة', 'warning'); return; }
      try {
        TicoEditor.editor.view.dispatch({ effects: window.CodeMirrorLib.setSearchQuery.of(TicoEditor.searchMod.buildReplaceQuery()) });
        window.CodeMirrorLib.findPrevious(TicoEditor.editor.view);
      } catch(e){}
    },

    closeReplaceBar: function(){
      var rb = document.getElementById('editorReplaceBar');
      if (rb) rb.classList.remove('show');
      TicoEditor.state.activeReplaceFind = '';
      TicoEditor.state.activeReplaceWith = '';
      if (TicoEditor.editor.view) {
        TicoEditor.editor.view.dispatch({
          effects: window.CodeMirrorLib.setSearchQuery.of(new window.CodeMirrorLib.SearchQuery({
            search:'', caseSensitive:false, wholeWord:false, literal:true, regexp:false, replace:''
          }))
        });
      }
    }
  };

  console.log('[TicoEditor] 09-search loaded');
})();