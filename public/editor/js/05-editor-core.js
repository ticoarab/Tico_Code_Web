/**
 * 05-editor-core.js — CodeMirror setup + Load Project + Save + Boot
 * @type module
 */
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  drawSelection, dropCursor, rectangularSelection, crosshairCursor,
  highlightSpecialChars, placeholder, tooltips
} from "@codemirror/view";
import { EditorState, Compartment } from "@codemirror/state";
import { defaultKeymap, history, historyKeymap, indentWithTab, undo, redo } from "@codemirror/commands";
import { searchKeymap, highlightSelectionMatches, search, setSearchQuery, SearchQuery, findNext, findPrevious, replaceNext, replaceAll } from "@codemirror/search";
import { foldGutter, indentOnInput, bracketMatching, foldKeymap, syntaxHighlighting, defaultHighlightStyle } from "@codemirror/language";
import { linter } from "@codemirror/lint";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, startCompletion } from "@codemirror/autocomplete";
import { html } from "@codemirror/lang-html";
import { css, cssLanguage } from "@codemirror/lang-css";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";

/* ============================================================
   EXPOSE CodeMirror Lib to other modules
   ============================================================ */
window.CodeMirrorLib = {
  EditorView, EditorState, Compartment,
  undo, redo,
  setSearchQuery, SearchQuery, findNext, findPrevious, replaceNext, replaceAll,
  startCompletion,
  oneDark, html, css, javascript
};

/* ============================================================
   COMPLETION SOURCES
   ============================================================ */
const CSS_PROPERTIES = [
  'align-items','align-content','align-self','animation','background','background-color',
  'background-image','background-size','background-position','background-repeat','border',
  'border-radius','border-color','border-width','border-style','bottom','box-shadow','box-sizing',
  'color','cursor','direction','display','filter','flex','flex-basis','flex-direction','flex-grow',
  'flex-shrink','flex-wrap','font','font-family','font-size','font-weight','font-style','gap',
  'grid-template-columns','grid-template-rows','grid-column','grid-row','height','justify-content',
  'justify-items','justify-self','left','letter-spacing','line-height','list-style','margin',
  'max-height','max-width','min-height','min-width','object-fit','opacity','order','outline',
  'overflow','padding','pointer-events','position','right','row-gap','text-align','text-decoration',
  'text-overflow','text-shadow','text-transform','top','transform','transition','user-select',
  'vertical-align','visibility','white-space','width','word-break','z-index'
];
const CSS_VALUES = ['absolute','auto','block','bold','border-box','both','center','column','contain','content-box','cover','dashed','disc','ease','ease-in-out','ellipsis','fixed','flex','flex-end','flex-start','grid','hidden','inherit','inline','inline-block','inline-flex','italic','left','linear','none','normal','nowrap','pointer','relative','repeat','reverse','right','row','scroll','solid','space-around','space-between','static','sticky','stretch','text','transparent','underline','uppercase','visible','wrap'];
const HTML_TAGS = ['a','article','aside','body','br','button','canvas','code','div','em','fieldset','figcaption','figure','footer','form','h1','h2','h3','h4','h5','h6','head','header','hr','html','i','iframe','img','input','label','li','link','main','nav','ol','option','p','pre','section','select','small','source','span','strong','style','sub','summary','sup','table','tbody','td','template','textarea','tfoot','th','thead','time','title','tr','ul','video'];
const HTML_ATTRS = ['accept','action','alt','async','autocomplete','autofocus','autoplay','charset','checked','class','cols','colspan','content','contenteditable','controls','data','datetime','defer','dir','disabled','download','draggable','enctype','for','form','height','hidden','href','id','integrity','label','lang','list','loop','max','maxlength','media','method','min','multiple','muted','name','pattern','placeholder','poster','preload','readonly','rel','required','reversed','role','rows','rowspan','scope','selected','size','sizes','slot','span','spellcheck','src','srcset','step','style','tabindex','target','title','type','value','width','wrap'];

function htmlCompletion(context){
  const word = context.matchBefore(/[\w-]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const lastOpen = before.lastIndexOf('<');
  const lastClose = before.lastIndexOf('>');
  const lastSpace = before.lastIndexOf(' ');
  if (lastOpen > lastClose) {
    const between = before.slice(lastOpen + 1);
    if (between.startsWith('/')) return null;
    if (lastSpace > lastOpen && between.trim()) {
      return { from: word.from, options: HTML_ATTRS.map(a => ({ label: a, type: 'attribute' })), validFor: /^[\w-]*$/ };
    }
    return { from: word.from, options: HTML_TAGS.map(t => ({ label: t, type: 'tag', apply: t + '>' })), validFor: /^[\w-]*$/ };
  }
  return null;
}

function cssCompletion(context){
  const word = context.matchBefore(/[\w-]*/);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const line = context.state.doc.lineAt(context.pos);
  const before = line.text.slice(0, context.pos - line.from);
  const colonIdx = before.lastIndexOf(':');
  const braceIdx = before.lastIndexOf('{');
  const semiIdx = before.lastIndexOf(';');
  const insideValue = colonIdx > braceIdx && colonIdx > semiIdx;
  return {
    from: word.from,
    options: insideValue
      ? CSS_VALUES.map(v => ({ label: v, type: 'keyword' }))
      : CSS_PROPERTIES.map(p => ({ label: p, type: 'property' })),
    validFor: /^[\w-]*$/
  };
}

const cssOverride = cssLanguage.data.of({ autocomplete: cssCompletion });

const VOID = new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);

function htmlLinter(view){
  const diags = [];
  const text = view.state.doc.toString();
  const rx = /<\/?([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*?(\/?)>/g;
  const stack = [];
  let m;
  while ((m = rx.exec(text)) !== null) {
    const full = m[0];
    const tag = m[1].toLowerCase();
    const isClosing = full.startsWith('</');
    const selfClose = m[2] === '/' || VOID.has(tag);
    if (selfClose) continue;
    if (!isClosing) stack.push({ name: tag, from: m.index, to: m.index + full.length });
    else {
      let found = false;
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].name === tag) { stack.splice(i, 1); found = true; break; }
      }
      if (!found) diags.push({ from: m.index, to: m.index + full.length, severity: 'error', message: 'وسم إغلاق </' + tag + '> بدون فتح' });
    }
  }
  stack.forEach(o => diags.push({ from: o.from, to: o.to, severity: 'error', message: 'وسم <' + o.name + '> غير مغلق' }));
  return diags;
}

/* ============================================================
   EDITOR SETUP
   ============================================================ */
const langComp = new Compartment();
const themeComp = new Compartment();
const fontComp = new Compartment();
const readOnlyComp = new Compartment();
const lintComp = new Compartment();

TicoEditor.editor = {
  view: null,

  getLanguage: function(filename){
    const ext = filename.split('.').pop().toLowerCase();
    if (ext === 'html' || ext === 'htm') return html({ autoCloseTags: true, matchClosingTags: true, selfClosingTags: true, nestedLanguages: true });
    if (ext === 'css') return css();
    if (ext === 'js') return javascript();
    return [];
  },
  getLinter: function(filename){
    const ext = filename.split('.').pop().toLowerCase();
    if (ext === 'html' || ext === 'htm') return linter(htmlLinter, { delay: 500 });
    return [];
  },
  getTheme: function(){
    const mode = document.documentElement.getAttribute('data-theme');
    return mode === 'dark' ? oneDark : [];
  },
  getFontTheme: function(size){
    return EditorView.theme({
      "&": { fontSize: size + "px" },
      ".cm-content": { fontSize: size + "px" },
      ".cm-gutters": { fontSize: (size - 1) + "px" }
    });
  },

  create: function(doc, filename){
    if (TicoEditor.editor.view) {
      TicoEditor.editor.view.destroy();
      TicoEditor.editor.view = null;
    }
    const container = document.getElementById('codeMirrorContainer');
    container.innerHTML = '';
    TicoEditor.editor.view = new EditorView({
      state: EditorState.create({
        doc: doc || '',
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightSpecialChars(),
          history(),
          foldGutter(),
          drawSelection(),
          dropCursor(),
          EditorState.allowMultipleSelections.of(true),
          indentOnInput(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          bracketMatching(),
          rectangularSelection(),
          crosshairCursor(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: false }),
          placeholder('ابدأ بكتابة الكود هنا... (Ctrl+Space للإكمال التلقائي)'),
          EditorView.lineWrapping,
          tooltips({ position: 'absolute' }),
          autocompletion({
            activateOnTyping: true,
            closeOnBlur: false,
            maxRenderedOptions: 30,
            defaultKeymap: true,
            icons: true,
            override: [htmlCompletion, cssCompletion]
          }),
          closeBrackets(),
          cssOverride,
          lintComp.of(TicoEditor.editor.getLinter(filename)),
          keymap.of([
            ...closeBracketsKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            ...foldKeymap,
            ...completionKeymap,
            indentWithTab
          ]),
          langComp.of(TicoEditor.editor.getLanguage(filename)),
          themeComp.of(TicoEditor.editor.getTheme()),
          fontComp.of(TicoEditor.editor.getFontTheme(TicoEditor.state.preferences.fontSize || 14)),
          readOnlyComp.of(EditorView.editable.of(true)),
          EditorView.updateListener.of(function(update){
            if (update.docChanged) {
              const val = update.state.doc.toString();
              TicoEditor.state.files[TicoEditor.state.currentFile] = val;
              TicoEditor.editor.refreshDirtyState(TicoEditor.state.currentFile);
              if (TicoEditor.state.preferences.autoSave) {
                if (TicoEditor.state.autoSaveTimer) clearInterval(TicoEditor.state.autoSaveTimer);
                TicoEditor.editor.startAutoSaveTimer();
              }
            }
          }),
          EditorView.domEventHandlers({
            keydown: function(event){
              const ctrl = event.ctrlKey || event.metaKey;
              if (ctrl && (event.key === 's' || event.key === 'S')) { event.preventDefault(); event.__ticoHandled = true; TicoEditor.editor.saveCurrentFile(); return true; }
              if (ctrl && event.key === 'f') { event.preventDefault(); TicoEditor.searchMod && TicoEditor.searchMod.openSearchModal(); return true; }
              if (ctrl && event.key === 'h') { event.preventDefault(); TicoEditor.searchMod && TicoEditor.searchMod.openReplaceModal(); return true; }
              if (ctrl && event.key === ' ') { event.preventDefault(); startCompletion(TicoEditor.editor.view); return true; }
              return false;
            }
          })
        ]
      }),
      parent: container
    });
    TicoEditor.editor.installKeyboardGuard();
    return TicoEditor.editor.view;
  },

  installKeyboardGuard: function(){
    const view = TicoEditor.editor.view;
    if (!view) return;
    const dom = view.contentDOM;
    if (dom.dataset.guardInstalled === '1') return;
    dom.dataset.guardInstalled = '1';
    const enable = function(){ dom.removeAttribute('inputmode'); };
    dom.addEventListener('touchstart', enable, { passive: true });
    dom.addEventListener('mousedown', enable);
    if (window.innerWidth <= 900) dom.setAttribute('inputmode', 'none');
  },

  setContent: function(content, filename){
    if (!TicoEditor.editor.view) { TicoEditor.editor.create(content, filename); return; }
    const view = TicoEditor.editor.view;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: content || '' } });
    view.dispatch({ effects: [ langComp.reconfigure(TicoEditor.editor.getLanguage(filename)), lintComp.reconfigure(TicoEditor.editor.getLinter(filename)) ] });
    TicoEditor.state.editorLoadedFile = filename;
  },

  getContent: function(){
    if (!TicoEditor.editor.view) return '';
    return TicoEditor.editor.view.state.doc.toString();
  },

  refreshTheme: function(){
    if (!TicoEditor.editor.view) return;
    TicoEditor.editor.view.dispatch({ effects: themeComp.reconfigure(TicoEditor.editor.getTheme()) });
  },

  setFontSize: function(size){
    if (!TicoEditor.editor.view) return;
    TicoEditor.editor.view.dispatch({ effects: fontComp.reconfigure(TicoEditor.editor.getFontTheme(size)) });
  },

  setReadOnly: function(ro){
    if (!TicoEditor.editor.view) return;
    TicoEditor.editor.view.dispatch({ effects: readOnlyComp.reconfigure(EditorView.editable.of(!ro)) });
  },

  focus: function(){
    if (!TicoEditor.editor.view) return;
    try {
      if (window.innerWidth <= 900) TicoEditor.editor.view.contentDOM.removeAttribute('inputmode');
      TicoEditor.editor.view.focus();
    } catch(e){}
  },

  blur: function(){
    if (TicoEditor.editor.view && TicoEditor.editor.view.hasFocus) {
      try { TicoEditor.editor.view.contentDOM.blur(); } catch(e){}
    }
  },

  requestMeasure: function(){
    if (TicoEditor.editor.view) {
      try { TicoEditor.editor.view.requestMeasure(); } catch(e){}
    }
  }
};

/* ============================================================
   DIRTY STATE + SAVE
   ============================================================ */
TicoEditor.editor.checkDirtyState = function(filename){
  if (!filename) return false;
  if (TicoEditor.state.originalFiles[filename] === undefined) return false;
  const current = (filename === TicoEditor.state.currentFile)
    ? TicoEditor.editor.getContent()
    : TicoEditor.state.files[filename];
  return current !== TicoEditor.state.originalFiles[filename];
};

TicoEditor.editor.markUnsaved = function(filename){
  if (!filename) return;
  TicoEditor.state.unsavedFiles[filename] = true;
  if (TicoEditor.filesUI) TicoEditor.filesUI.updateFileLedInList(filename);
  if (TicoEditor.filesUI) TicoEditor.filesUI.updateSaveUIState();
};

TicoEditor.editor.markSaved = function(filename){
  if (!filename) return;
  delete TicoEditor.state.unsavedFiles[filename];
  if (TicoEditor.filesUI) TicoEditor.filesUI.updateFileLedInList(filename);
  if (TicoEditor.filesUI) TicoEditor.filesUI.updateSaveUIState();
};

TicoEditor.editor.refreshDirtyState = function(filename){
  if (TicoEditor.editor.checkDirtyState(filename)) TicoEditor.editor.markUnsaved(filename);
  else TicoEditor.editor.markSaved(filename);
};

TicoEditor.editor.hasAnyUnsaved = function(){
  return Object.keys(TicoEditor.state.unsavedFiles).length > 0;
};

TicoEditor.editor.getUnsavedNames = function(){
  return Object.keys(TicoEditor.state.unsavedFiles);
};

TicoEditor.editor.saveFileByFilename = async function(filename, silent){
  if (!filename || !TicoEditor.state.projectIdentifier || !TicoEditor.state.owner) return false;
  if (TicoEditor.state.files[filename] === undefined && filename !== TicoEditor.state.currentFile) return false;
  const content = (filename === TicoEditor.state.currentFile)
    ? TicoEditor.editor.getContent()
    : (TicoEditor.state.files[filename] || '');
  TicoEditor.state.files[filename] = content;
  try {
    const res = await fetch(TicoEditor.const.API_PHP_BASE + 'save-file', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        project_identifier: TicoEditor.state.projectIdentifier,
        file_name: filename,
        file_content: content
      })
    });
    let data = null;
    try { data = await res.json(); } catch(e) {}
    if (res.ok && data && data.success) {
      TicoEditor.state.originalFiles[filename] = content;
      TicoEditor.editor.markSaved(filename);
      TicoEditor.markSavedNow();
      return true;
    }
    if (!silent) console.error('فشل حفظ الملف ' + filename);
    if (data && data.code === 'account_banned') TicoEditor.toast('حسابك محظور — لا يمكن الحفظ', 'error', 4000);
    return false;
  } catch(e){
    console.error('خطأ في حفظ الملف:', e);
    return false;
  }
};

TicoEditor.editor.saveAllUnsaved = async function(silent){
  const list = TicoEditor.editor.getUnsavedNames();
  if (list.length === 0) return true;
  let allOk = true;
  for (let i = 0; i < list.length; i++) {
    if (!await TicoEditor.editor.saveFileByFilename(list[i], silent)) allOk = false;
  }
  return allOk;
};

TicoEditor.editor.saveAllFiles = async function(silent){
  const keys = Object.keys(TicoEditor.state.files);
  let allOk = true;
  for (let i = 0; i < keys.length; i++) {
    if (!await TicoEditor.editor.saveFileByFilename(keys[i], silent)) allOk = false;
  }
  return allOk;
};

TicoEditor.editor.performSave = async function(){
  if (!TicoEditor.editor.hasAnyUnsaved()) {
    TicoEditor.toast('لا توجد تغييرات للحفظ', 'info');
    return false;
  }
  if (TicoEditor.state.saveMode === 'unspecified') {
    const choice = await TicoEditor.filesUI.showSaveModeDialog();
    if (!choice) return false;
    const remember = document.getElementById('rememberSaveChoice');
    if (remember && remember.checked) await TicoEditor.editor.persistSaveMode(choice);
    if (choice === 'all') {
      await TicoEditor.editor.saveAllUnsaved(false);
      TicoEditor.toast('تم حفظ جميع الملفات المعدلة', 'success');
    } else {
      await TicoEditor.editor.saveFileByFilename(TicoEditor.state.currentFile, false);
      TicoEditor.toast('تم حفظ الملف الحالي', 'success');
    }
    TicoEditor.filesUI.updateSaveUIState();
    return true;
  }
  if (TicoEditor.state.saveMode === 'all') {
    const before = TicoEditor.editor.getUnsavedNames();
    if (before.length === 0) { TicoEditor.toast('لا توجد تغييرات للحفظ', 'info'); return true; }
    const ok = await TicoEditor.editor.saveAllUnsaved(false);
    if (ok) TicoEditor.toast('تم حفظ ' + before.length + ' ملف(ات)', 'success');
    else TicoEditor.toast('تعذر حفظ بعض الملفات', 'error');
    TicoEditor.filesUI.updateSaveUIState();
    return true;
  }
  if (!TicoEditor.state.unsavedFiles[TicoEditor.state.currentFile]) {
    TicoEditor.toast('لا توجد تغييرات للحفظ', 'info');
    return true;
  }
  const ok = await TicoEditor.editor.saveFileByFilename(TicoEditor.state.currentFile, false);
  if (ok) TicoEditor.toast('تم حفظ الملف الحالي', 'success');
  else TicoEditor.toast('فشل حفظ الملف', 'error');
  TicoEditor.filesUI.updateSaveUIState();
  return true;
};

TicoEditor.editor.persistSaveMode = async function(mode){
  TicoEditor.state.saveMode = mode;
  TicoEditor.state.preferences.saveMode = mode;
  try { localStorage.setItem('userPreferences', JSON.stringify(TicoEditor.state.preferences)); } catch(e){}
  try { await TicoEditor.settings.persistPreferences(); } catch(e){}
};

TicoEditor.editor.saveCurrentFile = async function(){
  if (!TicoEditor.state.currentFile || !TicoEditor.state.projectIdentifier || !TicoEditor.state.owner) {
    TicoEditor.toast('لا يمكن حفظ الملف، بيانات غير مكتملة.', 'error');
    return;
  }
  await TicoEditor.editor.performSave();
};

/* ============================================================
   AUTO SAVE
   ============================================================ */
TicoEditor.editor.startAutoSaveTimer = function(){
  if (TicoEditor.state.autoSaveTimer) { clearInterval(TicoEditor.state.autoSaveTimer); TicoEditor.state.autoSaveTimer = null; }
  if (!TicoEditor.state.preferences.autoSave) return;
  let interval = parseInt(TicoEditor.state.preferences.saveInterval, 10) || 60;
  if (interval < 5) interval = 5;
  TicoEditor.state.autoSaveTimer = setInterval(TicoEditor.editor.autoSaveTick, interval * 1000);
};

let autoSaveRunning = false;
TicoEditor.editor.autoSaveTick = async function(){
  if (autoSaveRunning) return;
  if (!TicoEditor.state.isEditorReady || !TicoEditor.state.projectIdentifier) return;
  if (!TicoEditor.state.preferences.autoSave) return;
  autoSaveRunning = true;
  try { await TicoEditor.editor.autoSaveRun(); } finally { autoSaveRunning = false; }
};

TicoEditor.editor.autoSaveRun = async function(){
  let saved = 0;
  if (TicoEditor.state.saveMode === 'all' || TicoEditor.state.saveMode === 'unspecified') {
    const list = TicoEditor.editor.getUnsavedNames();
    if (list.length === 0) return;
    for (let i = 0; i < list.length; i++) {
      if (await TicoEditor.editor.saveFileByFilename(list[i], true)) saved++;
    }
  } else {
    if (!TicoEditor.state.unsavedFiles[TicoEditor.state.currentFile]) return;
    if (await TicoEditor.editor.saveFileByFilename(TicoEditor.state.currentFile, true)) saved++;
  }
  if (saved > 0) {
    TicoEditor.filesUI.updateSaveUIState();
    if (TicoEditor.state.preferences.autoSaveNotify) {
      TicoEditor.toast('تم الحفظ التلقائي (' + saved + ' ملف)', 'auto-save', 2000);
    }
  }
};

/* ============================================================
   OPEN FILE
   ============================================================ */
TicoEditor.editor.openFile = function(filename, forceReload, fromBottomNav){
  if (TicoEditor.state.files[filename] === undefined && filename !== TicoEditor.state.currentFile) return;
  const isSame = (filename === TicoEditor.state.currentFile);

  if (TicoEditor.state.currentFile && TicoEditor.editor.view && !isSame) {
    TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
  }

  if (isSame && TicoEditor.state.editorLoadedFile === filename && !forceReload) {
    if (!fromBottomNav && window.innerWidth > 900) TicoEditor.editor.focus();
    return;
  }

  TicoEditor.state.currentFile = filename;
  const content = TicoEditor.state.files[filename] === undefined ? '' : TicoEditor.state.files[filename];

  if (!TicoEditor.editor.view) TicoEditor.editor.create(content, filename);
  else TicoEditor.editor.setContent(content, filename);

  TicoEditor.editor.setReadOnly(false);
  document.getElementById('currentFileName').textContent = filename;
  document.getElementById('currentFileLang').textContent = TicoEditor.getFileLangLabel(filename);
  document.getElementById('currentFileIconBadge').innerHTML = '<i data-lucide="' + TicoEditor.getFileIconName(filename) + '"></i>';
  TicoEditor.refreshIcons();
  TicoEditor.filesUI.renderFileList();
  TicoEditor.filesUI.highlightNavTab(filename);
  if (window.innerWidth <= 900) document.getElementById('editorMain').classList.remove('preview-mode');
  TicoEditor.filesUI.updateSaveUIState();

  setTimeout(function(){
    TicoEditor.editor.requestMeasure();
    if (window.innerWidth <= 900 && fromBottomNav && TicoEditor.editor.view) {
      TicoEditor.editor.view.contentDOM.setAttribute('inputmode', 'none');
      try { TicoEditor.editor.view.contentDOM.blur(); } catch(e){}
    }
  }, 60);
};

/* ============================================================
   LOAD PROJECT
   ============================================================ */
TicoEditor.editor.loadProject = async function(identifier){
  const user = TicoEditor.getCurrentUser();
  if (!user || !user.username) {
    TicoEditor.toast('يرجى تسجيل الدخول أولاً.', 'error');
    setTimeout(function(){ window.location.href = '/login'; }, 800);
    return;
  }
  TicoEditor.state.owner = user.username;
  TicoEditor.state.user = user;

  if (!identifier) {
    TicoEditor.toast('معرف المشروع مفقود', 'error');
    setTimeout(function(){ window.location.href = TicoEditor.const.PROJECTS_PAGE_URL; }, 800);
    return;
  }
  TicoEditor.state.projectIdentifier = identifier;

  try {
    // Load preferences
    try {
      const res = await fetch(TicoEditor.const.API_PHP_BASE + 'get-preferences', { credentials: 'include' });
      const data = await res.json();
      if (data.success) {
        const p = data.preferences || {};
        TicoEditor.state.preferences = TicoEditor.mergePreferences(p);
        TicoEditor.state.saveMode = TicoEditor.state.preferences.saveMode;
        TicoEditor.state.autoSaveNotify = TicoEditor.state.preferences.autoSaveNotify;
        try { localStorage.setItem('userPreferences', JSON.stringify(TicoEditor.state.preferences)); } catch(e){}
        // تطبيق نظام الأرقام المختار في لوحة التحكم على كل الصفحة
        TicoEditor.refreshNumberFormat();
      }
    } catch(e){}

    // Apply preferences (theme + font)
    TicoEditor.theme.apply(TicoEditor.state.preferences.theme || 'system');
    TicoEditor.editor.setFontSize(TicoEditor.state.preferences.fontSize || 14);

    // Load files
    const url = TicoEditor.const.API_PHP_BASE + 'get-files?project=' + encodeURIComponent(identifier);
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error('فشل الاتصال بالخادم (' + res.status + ')');
    const data = await res.json();
    if (!data.success) throw new Error(data.message || 'فشل تحميل المشروع');

    TicoEditor.state.files = data.files || {};
    TicoEditor.state.originalFiles = {};
    Object.keys(TicoEditor.state.files).forEach(k => { TicoEditor.state.originalFiles[k] = TicoEditor.state.files[k]; });

    if (Object.keys(TicoEditor.state.files).length === 0) throw new Error('لا توجد ملفات في هذا المشروع');

    TicoEditor.state.projectName = data.project_name || identifier.replace(/_/g, ' ') || 'مشروع جديد';
    document.getElementById('projectNameDisplay').textContent = TicoEditor.state.projectName;
    document.title = TicoEditor.state.projectName + ' | تيكو كود';
    TicoEditor.state.lastSavedAt = TicoEditor.parseServerDate(data.last_saved_at);
    TicoEditor.updateLastSavedUI();

    TicoEditor.filesUI.renderFileList();
    const keys = Object.keys(TicoEditor.state.files);
    let targetFile = keys[0];
    if (TicoEditor.state.files['index.html'] !== undefined) targetFile = 'index.html';
    TicoEditor.editor.openFile(targetFile, true);

    // Load last export state
    try {
      const stored = localStorage.getItem('lastExportState_' + identifier);
      if (stored) {
        const p = JSON.parse(stored);
        if (p) {
          TicoEditor.state.lastExportState = p;
          TicoEditor.state.currentIconDataUrl = p.iconDataUrl || '';
        }
      }
    } catch(e){}

    if (window.innerWidth > 900) TicoEditor.preview.updatePreview();
    TicoEditor.state.isEditorReady = true;
    TicoEditor.editor.startAutoSaveTimer();

  } catch(err){
    console.error('loadProject:', err);
    TicoEditor.toast('تعذر تحميل الملفات: ' + err.message, 'error', 5000);
    TicoEditor.state.files = {};
    TicoEditor.state.originalFiles = {};
    TicoEditor.editor.showEditorError(err.message, true);
  }
};

TicoEditor.editor.showEditorError = function(message, canRetry){
  const c = document.getElementById('codeMirrorContainer');
  c.innerHTML = '';
  const wrap = document.createElement('div');
  wrap.className = 'editor-error-view';
  wrap.innerHTML =
    '<div class="error-icon-wrap"><i data-lucide="alert-triangle"></i></div>' +
    '<h3>تعذر تحميل الكود</h3>' +
    '<p>' + TicoEditor.escapeHtml(message || 'حدث خطأ غير معروف') + '</p>' +
    '<div class="error-actions">' +
      (canRetry ? '<button type="button" class="error-btn" id="editorErrorRetryBtn"><i data-lucide="refresh-cw"></i><span>إعادة المحاولة</span></button>' : '') +
      '<button type="button" class="error-btn secondary" id="editorErrorBackBtn"><i data-lucide="arrow-right"></i><span>العودة</span></button>' +
    '</div>';
  c.appendChild(wrap);
  TicoEditor.refreshIcons();
  const retry = document.getElementById('editorErrorRetryBtn');
  if (retry) retry.addEventListener('click', function(){
    const id = TicoEditor.getProjectIdentifier();
    if (id) { c.innerHTML = ''; TicoEditor.editor.loadProject(id); }
  });
  const back = document.getElementById('editorErrorBackBtn');
  if (back) back.addEventListener('click', function(){
    TicoEditor.state.isClosingIntentionally = true;
    window.location.href = TicoEditor.const.PROJECTS_PAGE_URL;
  });
};

/* ============================================================
   BOOT
   ============================================================ */
async function boot(){
  TicoEditor.refreshIcons();
  TicoEditor.theme.init();
  TicoEditor.modal.init();
  TicoEditor.initNumberLocalizer();
  TicoEditor.updateLastSavedUI();

  // Init UI modules (they only attach event listeners)
  if (TicoEditor.filesUI) TicoEditor.filesUI.init();
  if (TicoEditor.preview) TicoEditor.preview.init();
  if (TicoEditor.exportMod) TicoEditor.exportMod.init();
  if (TicoEditor.searchMod) TicoEditor.searchMod.init();
  if (TicoEditor.settings) TicoEditor.settings.init();

  // Create initial empty editor
  try {
    TicoEditor.editor.create('', 'index.html');
    TicoEditor.state.editorLoadedFile = 'index.html';
  } catch(e){
    console.error('فشل تهيئة المحرر:', e);
    TicoEditor.editor.showEditorError('تعذر تهيئة المحرر: ' + (e.message || 'خطأ غير معروف'), true);
    return;
  }

  // Load project
  const identifier = TicoEditor.getProjectIdentifier();
  if (identifier) {
    TicoEditor.editor.loadProject(identifier);
  } else {
    TicoEditor.toast('يرجى إنشاء مشروع جديد أولاً.', 'warning');
    setTimeout(function(){ window.location.href = TicoEditor.const.PROJECTS_PAGE_URL; }, 1500);
  }

  TicoEditor.refreshIcons();
  TicoEditor.refreshNumberFormat();
  console.log('[TicoEditor] 05-editor-core (module) booted');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}