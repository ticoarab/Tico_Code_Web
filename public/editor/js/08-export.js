/**
 * 08-export.js — نافذة التصدير: HTML + ملفات المشروع (منفصلة / ZIP / TAR.GZ) + APK
 *
 * - تظهر تكلفة النقاط بجانب كل خيار
 * - .ticocode و EXE معطّلان حالياً
 * - نافذة تأكيد قبل بدء البناء (الخصم + الاسترداد + الأيقونة الافتراضية)
 * - نافذة "رصيدك لا يكفي" مع زر الترقية (Free ← Pro، Pro ← Business)
 * - الخصم من الخادم (spend_id) والاسترداد يخص تلك العملية فقط
 * - بدون مكتبات خارجية: ZIP و TAR.GZ تُنشأ داخل المتصفح
 */
(function(){
  'use strict';

  /* الخصم الحالي (لمنع الاسترداد المزدوج): { id, amount, refunded } */
  var currentSpend = null;
  /* آخر خيارات حزمة المشروع (لإعادة المحاولة) */
  var lastFolderOpts = null;
  /* آخر ملفات منفصلة تم تنزيلها (لإعادة التنزيل) */
  var lastFilesBundle = null;

  var PACKAGE_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
  var POLL_INTERVAL_MS = 2000;
  var POLL_MAX_MS = 15 * 60 * 1000;
  var POLL_MAX_ERRORS = 15;

  function el(id){ return document.getElementById(id); }
  function n(v){ return TicoEditor.formatNumber(v); }
  function pointsWord(x){ return n(x) + (x === 1 ? ' نقطة' : ' نقاط'); }

  /* ============================================================
     حقول ذكية: اسم الحزمة + إصدار التطبيق
     ============================================================ */
  var JAVA_RESERVED = ['abstract','assert','boolean','break','byte','case','catch','char','class','const','continue','default','do','double','else','enum','extends','final','finally','float','for','goto','if','implements','import','instanceof','int','interface','long','native','new','package','private','protected','public','return','short','static','strictfp','super','switch','synchronized','this','throw','throws','transient','try','void','volatile','while','true','false','null'];

  function pkgRules(v) {
    var parts = v.split('.');
    var okChars = v.length > 0 && /^[a-z0-9_.]+$/.test(v);
    var twoParts = parts.length >= 2 && parts.every(function(p){ return p.length > 0; });
    var startsLetter = v.length > 0 && parts.every(function(p){ return /^[a-z]/.test(p); });
    var noReserved = v.length > 0 && !parts.some(function(p){ return JAVA_RESERVED.indexOf(p) !== -1; });
    var lengthOk = v.length >= 5 && v.length <= 100;
    return [
      { ok: okChars, label: 'حروف إنجليزية صغيرة وأرقام و _ ونقاط فقط' },
      { ok: twoParts, label: 'جزءان على الأقل مفصولان بنقطة (مثل com.name)' },
      { ok: startsLetter, label: 'كل جزء يبدأ بحرف' },
      { ok: noReserved, label: 'بدون كلمات محجوزة مثل class أو new أو int' },
      { ok: lengthOk, label: 'الطول بين 5 و 100 حرف' }
    ];
  }

  function slugPart(text) {
    var t = TicoEditor.transliterateArabic(String(text || '')).toLowerCase().replace(/[^a-z0-9_]/g, '').replace(/^[0-9_]+/, '');
    if (!t) t = 'app';
    if (JAVA_RESERVED.indexOf(t) !== -1) t = t + '_app';
    return t.substring(0, 30);
  }

  function sanitizePackage(raw) {
    var t = TicoEditor.transliterateArabic(String(raw || '')).toLowerCase().replace(/[^a-z0-9_.]/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '');
    var parts = t.split('.').map(function(p){
      p = p.replace(/^[0-9_]+/, '');
      if (p && JAVA_RESERVED.indexOf(p) !== -1) p = p + '_app';
      return p;
    }).filter(Boolean);
    if (parts.length === 0) return '';
    if (parts.length === 1) parts = ['com', 'ticocode', parts[0]];
    var out = parts.join('.');
    return out.length > 100 ? out.substring(0, 100).replace(/\.$/, '') : out;
  }

  function pkgSuggestions(current, appName) {
    var out = [];
    function add(v) {
      if (!v || v === current || out.indexOf(v) !== -1) return;
      if (pkgRules(v).every(function(r){ return r.ok; })) out.push(v);
    }
    add(sanitizePackage(current));
    var base = slugPart(appName || current.split('.').pop());
    add('com.ticocode.' + base);
    add('app.ticocode.' + base);
    add('com.' + slugPart((TicoEditor.state.user && TicoEditor.state.user.username) || 'user') + '.' + base);
    return out.slice(0, 3);
  }

  function verRules(v) {
    var parts = v.split('.');
    var nums = parts.every(function(p){ return /^[0-9]+$/.test(p); });
    var count = v.length > 0 && parts.length >= 1 && parts.length <= 3;
    var sizes = nums && parts.every(function(p, i){ return parseInt(p, 10) <= (i === 0 ? 999 : 99); });
    var notZero = nums && parts.some(function(p){ return parseInt(p, 10) > 0; });
    return [
      { ok: v.length > 0 && /^[0-9.]+$/.test(v) && nums, label: 'أرقام مفصولة بنقاط فقط (مثل 1.0.0)' },
      { ok: count, label: 'من جزء إلى ثلاثة أجزاء' },
      { ok: sizes, label: 'الجزء الأول حتى 999 والباقي حتى 99' },
      { ok: notZero, label: 'ليس صفراً بالكامل' }
    ];
  }

  function normalizeVersion(raw) {
    var t = String(raw || '').replace(/[^0-9.,]/g, '').replace(/,/g, '.').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, '');
    var parts = t.split('.').filter(Boolean).slice(0, 3).map(function(p, i){
      var n = parseInt(p, 10) || 0;
      return String(Math.min(n, i === 0 ? 999 : 99));
    });
    if (!parts.length) return '1.0.0';
    while (parts.length < 3) parts.push('0');
    return parts.join('.');
  }

  function versionCodeOf(v) {
    var p = v.split('.').map(function(x){ return parseInt(x, 10) || 0; });
    return (p[0] || 0) * 10000 + (p[1] || 0) * 100 + (p[2] || 0);
  }

  function rulesHtml(rules, started) {
    return rules.map(function(r){
      var cls = !started ? 'idle' : (r.ok ? 'ok' : 'bad');
      return '<li class="exp-rule ' + cls + '"><i data-lucide="' + (started && r.ok ? 'check-circle-2' : 'circle') + '"></i><span>' + TicoEditor.escapeHtml(r.label) + '</span></li>';
    }).join('');
  }

  function chipsHtml(list) {
    return list.map(function(v){
      return '<button type="button" class="exp-chip" data-fill="' + TicoEditor.escapeHtml(v) + '" dir="ltr">' + TicoEditor.escapeHtml(v) + '</button>';
    }).join('');
  }

  /* ============================================================
     ZIP / TAR / GZIP — بدون مكتبات خارجية
     ============================================================ */
  var CRC_TABLE = null;
  function crc32(bytes){
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (var i = 0; i < 256; i++) {
        var c = i;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        CRC_TABLE[i] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var j = 0; j < bytes.length; j++) crc = CRC_TABLE[(crc ^ bytes[j]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  async function streamTransform(bytes, format){
    if (typeof CompressionStream === 'undefined') return null;
    try {
      var cs = new CompressionStream(format);
      var writer = cs.writable.getWriter();
      writer.write(bytes);
      writer.close();
      var buf = await new Response(cs.readable).arrayBuffer();
      return new Uint8Array(buf);
    } catch(e) { return null; }
  }

  async function buildZip(entries){
    var enc = new TextEncoder();
    var chunks = [];
    var central = [];
    var offset = 0;
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

    for (var i = 0; i < entries.length; i++) {
      var nameBytes = enc.encode(entries[i].name);
      var data = entries[i].data;
      var crc = crc32(data);
      var method = 0;
      var body = data;
      var deflated = await streamTransform(data, 'deflate-raw');
      if (deflated && deflated.length < data.length) { method = 8; body = deflated; }

      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true); // UTF-8 names
      local.setUint16(8, method, true);
      local.setUint16(10, dosTime, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, body.length, true);
      local.setUint32(22, data.length, true);
      local.setUint16(26, nameBytes.length, true);
      local.setUint16(28, 0, true);
      chunks.push(new Uint8Array(local.buffer), nameBytes, body);

      var cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, method, true);
      cd.setUint16(12, dosTime, true);
      cd.setUint16(14, dosDate, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, body.length, true);
      cd.setUint32(24, data.length, true);
      cd.setUint16(28, nameBytes.length, true);
      cd.setUint16(30, 0, true);
      cd.setUint16(32, 0, true);
      cd.setUint16(34, 0, true);
      cd.setUint16(36, 0, true);
      cd.setUint32(38, 0, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), nameBytes);

      offset += 30 + nameBytes.length + body.length;
    }

    var cdSize = 0;
    central.forEach(function(c){ cdSize += c.length; });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(4, 0, true);
    end.setUint16(6, 0, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    end.setUint16(20, 0, true);

    return new Blob(chunks.concat(central, [new Uint8Array(end.buffer)]), { type: 'application/zip' });
  }

  function tarOctal(num, len){
    var s = num.toString(8);
    while (s.length < len - 1) s = '0' + s;
    return s + '\0';
  }

  function tarHeader(prefix, name, size, mtime){
    var enc = new TextEncoder();
    var h = new Uint8Array(512);
    function put(str, pos, max){
      var b = enc.encode(str);
      h.set(b.subarray(0, max), pos);
    }
    put(name, 0, 100);
    put('0000644\0', 100, 8);
    put('0000000\0', 108, 8);
    put('0000000\0', 116, 8);
    put(tarOctal(size, 12), 124, 12);
    put(tarOctal(mtime, 12), 136, 12);
    for (var i = 148; i < 156; i++) h[i] = 0x20; // checksum placeholder
    h[156] = 0x30; // regular file
    put('ustar\0', 257, 6);
    put('00', 263, 2);
    put(prefix, 345, 155);
    var sum = 0;
    for (var j = 0; j < 512; j++) sum += h[j];
    put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
    return h;
  }

  async function buildTar(folder, entries){
    var chunks = [];
    var mtime = Math.floor(Date.now() / 1000);
    entries.forEach(function(e){
      chunks.push(tarHeader(folder, e.name, e.data.length, mtime));
      chunks.push(e.data);
      var pad = (512 - (e.data.length % 512)) % 512;
      if (pad) chunks.push(new Uint8Array(pad));
    });
    chunks.push(new Uint8Array(1024));
    var total = 0;
    chunks.forEach(function(c){ total += c.length; });
    var out = new Uint8Array(total);
    var pos = 0;
    chunks.forEach(function(c){ out.set(c, pos); pos += c.length; });
    return out;
  }

  function triggerDownload(blob, filename){
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function(){ URL.revokeObjectURL(url); }, 4000);
  }

  /* ============================================================
     MODULE
     ============================================================ */
  TicoEditor.exportMod = {

    getPendingSpendId: function(){
      return currentSpend && !currentSpend.refunded ? currentSpend.id : null;
    },

    init: function(){
      var E = TicoEditor.exportMod;

      var exportBtn = el('exportBtn');
      var closeBtn = el('exportModalClose');
      var actionBtn = el('exportActionBtn');
      var backToStep1 = el('backToStep1');
      var backFromFolder = el('backFromFolder');
      var buildApkBtn = el('buildApkBtn');
      var buildFolderBtn = el('buildFolderBtn');
      var buildCloseBtn = el('buildCloseBtn');
      var buildCancelBtn = el('buildCancelBtn');
      var buildDownloadBtn = el('buildDownloadBtn');
      var buildRetryBtn = el('buildRetryBtn');
      var buildShareBtn = el('buildShareBtn');

      if (exportBtn) exportBtn.addEventListener('click', E.openModal);
      if (closeBtn) closeBtn.addEventListener('click', E.closeModal);
      if (actionBtn) actionBtn.addEventListener('click', E.performExport);
      if (backToStep1) backToStep1.addEventListener('click', E.apkBack);
      var apkNextBtn = el('apkNextBtn');
      if (apkNextBtn) apkNextBtn.addEventListener('click', E.apkNext);
      var pkgInput = el('packageName'), verInput = el('appVersion');
      if (pkgInput) pkgInput.addEventListener('input', function(){ this.value = this.value.replace(/\s/g, '').toLowerCase(); E.paintPackage(true); });
      if (verInput) verInput.addEventListener('input', function(){ E.paintVersion(true); });
      var nameInput = el('appName');
      if (nameInput) nameInput.addEventListener('input', function(){ if (el('packageName').value.trim() && !pkgRules(el('packageName').value.trim()).every(function(r){ return r.ok; })) E.paintPackage(true); });
      var apkStepEl = el('apkStep');
      if (apkStepEl) apkStepEl.addEventListener('click', function(e){
        var chip = e.target.closest('.exp-chip');
        if (!chip) return;
        var wrap = chip.closest('#pkgChips') ? pkgInput : verInput;
        if (wrap) { wrap.value = chip.getAttribute('data-fill'); (wrap === pkgInput ? E.paintPackage : E.paintVersion)(true); }
      });
      var agree = el('agreeTerms');
      if (agree) agree.addEventListener('change', function(){ var er = el('agreeError'); if (er) er.hidden = this.checked; });
      if (backFromFolder) backFromFolder.addEventListener('click', E.goBackToStep1);
      if (buildApkBtn) buildApkBtn.addEventListener('click', E.beginApkFlow);
      if (buildFolderBtn) buildFolderBtn.addEventListener('click', E.onFolderNext);
      if (buildCloseBtn) buildCloseBtn.addEventListener('click', E.closeBuildWindow);
      if (buildCancelBtn) buildCancelBtn.addEventListener('click', function(){ E.cancelBuild(false); });
      if (buildDownloadBtn) buildDownloadBtn.addEventListener('click', E.downloadBuiltFile);
      if (buildRetryBtn) buildRetryBtn.addEventListener('click', E.retryBuild);
      if (buildShareBtn) buildShareBtn.addEventListener('click', function(){ TicoEditor.toast('ميزة المشاركة قريباً', 'info'); });

      // نافذة التأكيد
      var bcOk = el('buildConfirmOk');
      var bcCancel = el('buildConfirmCancel');
      var bcClose = el('buildConfirmClose');
      if (bcOk) bcOk.addEventListener('click', E.confirmBuildProceed);
      if (bcCancel) bcCancel.addEventListener('click', E.cancelBuildConfirm);
      if (bcClose) bcClose.addEventListener('click', E.cancelBuildConfirm);

      // نافذة نفاد النقاط
      var npClose = el('noPointsClose');
      if (npClose) npClose.addEventListener('click', E.closeNoPoints);

      // خيارات التصدير
      var opts = el('exportOptions');
      if (opts) opts.addEventListener('click', function(e){
        var opt = e.target.closest('.export-option');
        if (!opt) return;
        var val = opt.dataset.option;
        if (opt.classList.contains('disabled')) {
          if (val === 'ticocode') TicoEditor.toast('تصدير .ticocode غير متاح الآن، وسيُضاف لاحقاً', 'info');
          else if (val === 'exe') TicoEditor.toast('تصدير EXE سيُضاف لاحقاً', 'info');
          return;
        }
        if (val) {
          TicoEditor.state.selectedOption = val;
          E.updateOptionsUI();
          E.updateButton();
        }
      });

      // خيارات صيغة الحزمة
      TicoEditor.$$('input[name="folderFormat"]').forEach(function(r){
        r.addEventListener('change', E.updateFolderFormatUI);
      });
      var folderName = el('folderName');
      if (folderName) folderName.addEventListener('keydown', function(e){
        if (e.key === 'Enter') { e.preventDefault(); E.onFolderNext(); }
      });

      // Icon picker
      var iconPicker = el('iconPicker');
      var iconFileInput = el('iconFile');
      var iconChangeBtn = el('iconChangeBtn');
      var iconRemoveBtn = el('iconRemoveBtn');
      if (iconPicker) {
        iconPicker.addEventListener('click', function(e){
          if (e.target.closest('#iconChangeBtn') || e.target.closest('#iconRemoveBtn')) return;
          iconFileInput && iconFileInput.click();
        });
        iconPicker.addEventListener('keydown', function(e){
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            iconFileInput && iconFileInput.click();
          }
        });
        ['dragenter', 'dragover'].forEach(function(ev){
          iconPicker.addEventListener(ev, function(e){ e.preventDefault(); e.stopPropagation(); iconPicker.classList.add('dragover'); });
        });
        ['dragleave', 'drop'].forEach(function(ev){
          iconPicker.addEventListener(ev, function(e){ e.preventDefault(); e.stopPropagation(); iconPicker.classList.remove('dragover'); });
        });
        iconPicker.addEventListener('drop', function(e){
          if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
            E.handleIconFile(e.dataTransfer.files[0]);
          }
        });
      }
      if (iconFileInput) iconFileInput.addEventListener('change', function(){
        if (this.files && this.files[0]) E.handleIconFile(this.files[0]);
      });
      if (iconChangeBtn) iconChangeBtn.addEventListener('click', function(e){ e.stopPropagation(); iconFileInput && iconFileInput.click(); });
      if (iconRemoveBtn) iconRemoveBtn.addEventListener('click', function(e){
        e.stopPropagation();
        E.clearIconPreview();
        TicoEditor.toast('أزلنا الأيقونة', 'info', 1600);
      });

      var appNameInput = el('appName');
      if (appNameInput) appNameInput.addEventListener('input', function(){
        var v = this.value.trim();
        if (v && !TicoEditor.state.lastExportState.packageName) {
          var pkg = el('packageName');
          if (pkg) pkg.value = TicoEditor.generatePackageNameFromProject(v);
        }
      });
    },

    /* ===================== EXPORT MODAL ===================== */
    setHeader: function(icon, title, sub){
      var h = el('exportModalTitle');
      var subEl = el('exportModalSub');
      if (h) h.innerHTML = '<i data-lucide="' + icon + '" id="exportModalIcon"></i><span id="exportModalTitleText">' + TicoEditor.escapeHtml(title) + '</span>';
      if (subEl) subEl.textContent = sub || '';
      TicoEditor.refreshIcons();
    },

    showStep: function(name){
      var step1 = el('step1');
      var apkStep = el('apkStep');
      var folderStep = el('folderStep');
      if (step1) step1.style.display = name === 'step1' ? 'block' : 'none';
      if (apkStep) apkStep.classList.toggle('active', name === 'apkStep');
      if (folderStep) folderStep.classList.toggle('active', name === 'folderStep');
      var E = TicoEditor.exportMod;
      if (name === 'step1') E.setHeader('package', 'تصدير المشروع', 'اختر طريقة التصدير');
      else if (name === 'folderStep') E.setHeader('folder-archive', 'تصدير ملفات المشروع', 'اختر طريقة التنزيل ثم اضغط "تصدير"');
      else if (name === 'apkStep') E.showApkPane(E.apkPaneIndex || 0);
      TicoEditor.refreshIcons();
    },

    /* ===================== APK: الخطوات ===================== */
    apkPaneIndex: 0,

    showApkPane: function(i){
      var E = TicoEditor.exportMod;
      E.apkPaneIndex = i;
      for (var n = 0; n < 3; n++) {
        var pane = el('apkPane' + (n + 1));
        if (pane) pane.classList.toggle('active', n === i);
      }
      TicoEditor.$$('#apkStepper .exp-step').forEach(function(st, idx){
        st.classList.toggle('active', idx === i);
        st.classList.toggle('done', idx < i);
      });
      var back = el('apkBackLabel'); if (back) back.textContent = i === 0 ? 'رجوع' : 'السابق';
      var next = el('apkNextBtn'); if (next) next.style.display = i < 2 ? '' : 'none';
      var build = el('buildApkBtn'); if (build) build.style.display = i === 2 ? '' : 'none';
      var subs = ['الخطوة 1 من 3: الأساسيات (الاسم والحزمة والإصدار والأيقونة)', 'الخطوة 2 من 3: الكماليات (ميزات إضافية)', 'الخطوة 3 من 3: الموافقة وبدء البناء'];
      E.setHeader('smartphone', 'تصدير تطبيق APK', subs[i]);
      if (i === 1) E.applyPlanLocks();
      if (i === 2) E.renderApkSummary();
      var body = document.querySelector('#exportModal .modal-body'); if (body) body.scrollTop = 0;
    },

    apkBack: function(){
      var E = TicoEditor.exportMod;
      if (E.apkPaneIndex > 0) E.showApkPane(E.apkPaneIndex - 1);
      else E.goBackToStep1();
    },

    apkNext: function(){
      var E = TicoEditor.exportMod;
      if (E.apkPaneIndex === 0 && !E.validateBasics(true)) return;
      if (E.apkPaneIndex < 2) E.showApkPane(E.apkPaneIndex + 1);
    },

    /** يتحقق من القسم الأول (الأساسيات) */
    validateBasics: function(focus){
      var name = (el('appName').value || '').trim();
      var pkg = (el('packageName').value || '').trim();
      var ver = (el('appVersion').value || '').trim();
      var E = TicoEditor.exportMod;
      E.paintPackage(true); E.paintVersion(true);
      if (!name) { TicoEditor.toast('اكتب اسم التطبيق', 'error'); if (focus) el('appName').focus(); return false; }
      if (name.length > 60) { TicoEditor.toast('اسم التطبيق طويل (الحد 60 حرفاً)', 'error'); return false; }
      if (!pkgRules(pkg).every(function(r){ return r.ok; })) { TicoEditor.toast('اسم الحزمة غير صحيح. اختر أحد الاقتراحات أو صحّحه', 'error', 4000); if (focus) el('packageName').focus(); return false; }
      if (!verRules(ver).every(function(r){ return r.ok; })) { TicoEditor.toast('إصدار التطبيق غير صحيح', 'error'); if (focus) el('appVersion').focus(); return false; }
      return true;
    },

    paintPackage: function(started){
      var inp = el('packageName'); if (!inp) return;
      var v = inp.value.trim();
      var rules = pkgRules(v);
      var all = rules.every(function(r){ return r.ok; });
      el('pkgRules').innerHTML = rulesHtml(rules, started || v.length > 0);
      inp.classList.toggle('invalid', v.length > 0 && !all);
      inp.classList.toggle('valid', all);
      var sug = el('pkgSuggest');
      if (!all && v.length > 0) {
        var list = pkgSuggestions(v, (el('appName') && el('appName').value) || '');
        el('pkgChips').innerHTML = chipsHtml(list);
        sug.hidden = list.length === 0;
      } else sug.hidden = true;
      TicoEditor.refreshIcons();
    },

    paintVersion: function(started){
      var inp = el('appVersion'); if (!inp) return;
      var v = inp.value.trim();
      var rules = verRules(v);
      var all = rules.every(function(r){ return r.ok; });
      el('verRules').innerHTML = rulesHtml(rules, started || v.length > 0);
      inp.classList.toggle('invalid', v.length > 0 && !all);
      inp.classList.toggle('valid', all);
      var sug = el('verSuggest');
      var norm = normalizeVersion(v);
      if (!all && v.length > 0) { el('verChips').innerHTML = chipsHtml([norm]); sug.hidden = false; }
      else sug.hidden = true;
      el('verCodeHint').textContent = all ? 'رقم الإصدار الداخلي: ' + TicoEditor.convertDigits(String(versionCodeOf(v))) + ' (يُحسب تلقائياً)' : '';
      TicoEditor.refreshIcons();
    },

    /** الميزات المدفوعة: تُقفل في الخطة المجانية */
    applyPlanLocks: function(){
      var P = TicoEditor.points;
      var paid = !!(P && P.isPaidPlan());
      var off = el('featOffline'), wm = el('featWatermark');
      if (off) { off.disabled = !paid; if (!paid) off.checked = false; }
      if (wm) { wm.disabled = !paid; if (!paid) wm.checked = true; }
      var c1 = el('featOfflineCard'), c2 = el('featWatermarkCard');
      if (c1) c1.classList.toggle('locked', !paid);
      if (c2) c2.classList.toggle('locked', !paid);
      var l1 = el('featOfflineLock'), l2 = el('featWatermarkLock');
      if (l1) l1.style.display = paid ? 'none' : 'flex';
      if (l2) l2.style.display = paid ? 'none' : 'flex';
      TicoEditor.refreshIcons();
    },

    renderApkSummary: function(){
      var P = TicoEditor.points;
      var unlimited = P.isUnlimited();
      var cost = P.getBaseCost('apk');
      var hasIcon = !!TicoEditor.state.currentIconDataUrl;
      var rows = [
        ['اسم التطبيق', (el('appName').value || '').trim()],
        ['اسم الحزمة', (el('packageName').value || '').trim(), true],
        ['الإصدار', (el('appVersion').value || '').trim(), true],
        ['الأيقونة', hasIcon ? 'مخصصة' : 'الافتراضية'],
        ['تشغيل بدون إنترنت', el('featOffline').checked ? 'مفعّل' : 'معطّل'],
        ['العلامة المائية', el('featWatermark').checked ? 'تظهر' : 'بدون علامة'],
        ['التكلفة', unlimited ? 'بدون نقاط' : (cost + (cost === 1 ? ' نقطة' : ' نقاط'))]
      ];
      el('apkSummary').innerHTML = rows.map(function(r){
        return '<div class="exp-sum-row"><span>' + TicoEditor.escapeHtml(r[0]) + '</span><b' + (r[2] ? ' dir="ltr"' : '') + '>' + TicoEditor.escapeHtml(r[1]) + '</b></div>';
      }).join('');
    },

    openModal: function(){
      var E = TicoEditor.exportMod;
      TicoEditor.state.selectedOption = 'html';
      E.updateOptionsUI();
      E.updateOptionCosts();
      E.updateButton();
      E.showStep('step1');
      TicoEditor.modal.open('exportModal');
      if (TicoEditor.points) TicoEditor.points.load();
    },

    closeModal: function(){
      TicoEditor.modal.close('exportModal');
      TicoEditor.exportMod.showStep('step1');
    },

    updateOptionsUI: function(){
      TicoEditor.$$('#exportOptions .export-option').forEach(function(opt){
        if (opt.classList.contains('disabled')) { opt.classList.remove('selected'); return; }
        opt.classList.toggle('selected', opt.dataset.option === TicoEditor.state.selectedOption);
      });
    },

    /** يعرض تكلفة كل خيار بجانبه */
    updateOptionCosts: function(){
      var P = TicoEditor.points;
      if (!P) return;
      var paid = P.isUnlimited();
      TicoEditor.$$('#exportOptions [data-cost-for]').forEach(function(badge){
        var type = badge.getAttribute('data-cost-for');
        var base = P.getBaseCost(type);
        badge.classList.remove('free', 'paid', 'cost');
        if (base === 0) {
          badge.textContent = 'مجاني';
          badge.classList.add('free');
        } else if (paid) {
          badge.textContent = 'بدون نقاط';
          badge.classList.add('paid');
        } else {
          badge.textContent = pointsWord(base);
          badge.classList.add('cost');
        }
      });
    },

    updateButton: function(){
      var btn = el('exportActionBtn');
      if (!btn) return;
      var sel = TicoEditor.state.selectedOption;
      if (sel === 'apk' || sel === 'folder') {
        btn.innerHTML = '<i data-lucide="arrow-left"></i><span>التالي</span>';
      } else {
        btn.innerHTML = '<i data-lucide="download"></i><span>تصدير</span>';
      }
      btn.disabled = false;
      TicoEditor.refreshIcons();
    },

    performExport: function(){
      var E = TicoEditor.exportMod;
      var opt = TicoEditor.state.selectedOption;
      if (opt === 'apk') {
        E.showStep('apkStep');
        E.prepareApkStep();
        return;
      }
      if (opt === 'folder') {
        E.showStep('folderStep');
        E.prepareFolderStep();
        return;
      }
      if (opt === 'html') { E.closeModal(); E.exportFullHTML(); return; }
      TicoEditor.toast('هذا الخيار غير متاح الآن', 'info');
    },

    goBackToStep1: function(){
      var E = TicoEditor.exportMod;
      E.showStep('step1');
      TicoEditor.state.selectedOption = 'html';
      E.updateOptionsUI();
      E.updateButton();
    },

    /* ===================== APK PREP ===================== */
    prepareApkStep: function(){
      var appName = el('appName');
      var pkg = el('packageName');
      var last = TicoEditor.state.lastExportState;
      if (appName) appName.value = last.appName || TicoEditor.state.projectName || 'تطبيق تيكو';
      if (pkg) pkg.value = last.packageName || TicoEditor.generatePackageNameFromProject(TicoEditor.state.projectName);
      var ver = el('appVersion'); if (ver) ver.value = last.version || '1.0.0';
      var off = el('featOffline'); if (off) off.checked = !!last.offline;
      var wm = el('featWatermark'); if (wm) wm.checked = last.watermark === undefined ? true : !!last.watermark;
      var agree = el('agreeTerms'); if (agree) agree.checked = false;
      var er = el('agreeError'); if (er) er.hidden = true;
      if (last.iconDataUrl) TicoEditor.exportMod.setIconPreview(last.iconDataUrl, last.iconFileName || 'icon.png');
      else TicoEditor.exportMod.clearIconPreview();
      var E = TicoEditor.exportMod;
      E.paintPackage(false); E.paintVersion(false);
      E.applyPlanLocks();
      E.showApkPane(0);
    },

    setIconPreview: function(dataUrl, fileName){
      TicoEditor.state.currentIconDataUrl = dataUrl || '';
      var img = el('iconPreview');
      var box = el('iconPreviewBox');
      var ph = el('iconPlaceholder');
      var title = el('iconPickerTitle');
      var hint = el('iconPickerHint');
      var actions = el('iconPickerActions');
      var note = el('iconDefaultNote');
      if (dataUrl) {
        if (img) { img.src = dataUrl; img.classList.add('show'); }
        if (box) box.classList.add('has-image');
        if (ph) ph.style.display = 'none';
        if (title) title.textContent = fileName || 'أيقونة التطبيق';
        if (hint) hint.textContent = 'اضغط "تغيير" لاختيار صورة أخرى، أو "إزالة" لحذفها.';
        if (actions) actions.style.display = 'flex';
        if (note) note.style.display = 'none';
        TicoEditor.refreshIcons();
      } else {
        TicoEditor.exportMod.clearIconPreview();
      }
    },

    clearIconPreview: function(){
      TicoEditor.state.currentIconDataUrl = '';
      var img = el('iconPreview');
      var box = el('iconPreviewBox');
      var ph = el('iconPlaceholder');
      var title = el('iconPickerTitle');
      var hint = el('iconPickerHint');
      var actions = el('iconPickerActions');
      var input = el('iconFile');
      var note = el('iconDefaultNote');
      if (img) { img.src = ''; img.classList.remove('show'); }
      if (box) box.classList.remove('has-image');
      if (ph) ph.style.display = 'flex';
      if (title) title.textContent = 'اختر أيقونة للتطبيق';
      if (hint) hint.textContent = 'اضغط لاختيار صورة أو اسحبها هنا. الأفضل PNG بحجم 512×512.';
      if (actions) actions.style.display = 'none';
      if (input) input.value = '';
      if (note) note.style.display = 'flex';
      TicoEditor.refreshIcons();
    },

    handleIconFile: function(file){
      if (!file) return;
      if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
        TicoEditor.toast('الصيغة غير مدعومة. استخدم PNG أو JPG أو WEBP', 'error');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        TicoEditor.toast('حجم الأيقونة كبير (الحد 5 ميجابايت)', 'error');
        return;
      }
      var reader = new FileReader();
      reader.onload = function(e){
        TicoEditor.exportMod.setIconPreview(e.target.result, file.name);
        TicoEditor.toast('تم اختيار الأيقونة', 'success', 1600);
      };
      reader.readAsDataURL(file);
    },

    /* ===================== HTML EXPORT (مجاني) ===================== */
    exportFullHTML: async function(){
      var E = TicoEditor.exportMod;
      if (TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
      }
      E.openBuildWindow('html');

      E.setProgress(3, 'جاري حفظ الملفات...');
      E.addMsg('نحفظ ملفاتك أولاً...', 'info');
      var saved = await TicoEditor.editor.saveAllFiles(true);
      E.addMsg(saved ? 'تم حفظ الملفات' : 'تعذر حفظ بعض الملفات', saved ? 'success' : 'error');
      await E.sleep(300);

      var htmlC = TicoEditor.state.files['index.html'] || '';
      var cssC = TicoEditor.state.files['style.css'] || '';
      var jsC = TicoEditor.state.files['script.js'] || '';

      if (!htmlC && !cssC && !jsC) {
        E.addMsg('لا يوجد ما يمكن تصديره', 'error');
        E.showResult(false, 'لا يوجد محتوى', 'ملفاتك فارغة.');
        return;
      }

      E.setProgress(30, 'جاري دمج الملفات...');
      E.addMsg('نرسل ملفاتك للدمج...', 'info');

      try {
        var res = await fetch(TicoEditor.const.API_PHP_BASE + 'compile', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ html: htmlC, css: cssC, js: jsC })
        });
        if (!res.ok) throw new Error('فشل الاتصال (' + res.status + ')');
        var data = await res.json();
        E.setProgress(90, 'جاري تجهيز الملف...');
        E.addMsg('الملف جاهز', 'success');
        await E.sleep(300);
        if (data.success && data.html) {
          TicoEditor.state.lastBuiltHtml = data.html;
          TicoEditor.state.lastBuiltFileName = TicoEditor.safeFileName(TicoEditor.state.projectName, 'index') + '.html';
          E.setProgress(100, 'اكتمل التصدير');
          E.addMsg('حجم الملف: ' + n(data.size || data.html.length) + ' حرف', 'success');
          E.showResult(true, 'تم التصدير بنجاح', 'الملف جاهز، اضغط "تنزيل".');
          E.logExport('html', 'success', data.size || data.html.length, null);
        } else {
          throw new Error(data.message || 'فشل التجميع');
        }
      } catch(err) {
        E.setProgress(100, 'فشل التصدير');
        E.addMsg('خطأ: ' + err.message, 'error');
        E.showResult(false, 'فشل التصدير', 'لم نستطع دمج الملفات. حاول مرة أخرى.');
        E.logExport('html', 'failed', 0, err.message);
      }
    },

    /* ===================== حزمة المشروع (مجلد / ZIP / TAR.GZ) ===================== */
    prepareFolderStep: function(){
      var input = el('folderName');
      var last = TicoEditor.state.compressedFolderName;
      if (input) input.value = last || TicoEditor.safeFileName(TicoEditor.state.projectName, 'project');
      var type = TicoEditor.state.compressedFolderType || 'zip';
      if (type === 'plain') type = 'files';
      var radio = document.querySelector('input[name="folderFormat"][value="' + type + '"]');
      if (radio) radio.checked = true;
      TicoEditor.exportMod.updateFolderFormatUI();
    },

    getFolderFormat: function(){
      var r = document.querySelector('input[name="folderFormat"]:checked');
      return r ? r.value : 'zip';
    },

    updateFolderFormatUI: function(){
      var fmt = TicoEditor.exportMod.getFolderFormat();
      TicoEditor.$$('#folderFormats .folder-format-option').forEach(function(opt){
        var input = opt.querySelector('input');
        opt.classList.toggle('selected', !!(input && input.checked));
      });
      var note = el('folderFormatNote');
      if (!note) return;
      var text = '';
      if (fmt === 'files') text = 'قد يسألك المتصفح السماح بتنزيل عدة ملفات. اضغط "سماح" ليكتمل التنزيل.';
      else if (fmt === 'zip') text = 'ملف مضغوط واحد يحتوي كل ملفات المشروع داخل مجلد باسمك.';
      else text = typeof CompressionStream === 'undefined'
        ? 'متصفحك لا يدعم الضغط، لذلك سيُنزَّل الأرشيف بصيغة TAR بدون ضغط.'
        : 'أرشيف مضغوط يعمل على Linux و macOS وويندوز 11.';
      note.textContent = text;
    },

    onFolderNext: async function(){
      var E = TicoEditor.exportMod;
      var nameInput = el('folderName');
      var raw = nameInput ? nameInput.value.trim() : '';
      var name = TicoEditor.safeFileName(raw, '');
      if (!raw || !name) {
        if (nameInput) nameInput.classList.add('invalid');
        TicoEditor.toast('اكتب اسماً للمجلد', 'error');
        return;
      }
      if (nameInput) nameInput.classList.remove('invalid');
      var format = E.getFolderFormat();
      TicoEditor.state.compressedFolderType = format;
      TicoEditor.state.compressedFolderName = name;

      lastFolderOpts = { name: name, format: format };
      E.closeModal();
      E.runFolderExport(lastFolderOpts);
    },

    runFolderExport: async function(opts){
      var E = TicoEditor.exportMod;
      if (TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
      }
      E.openBuildWindow('folder');
      E.setProgress(5, 'جاري حفظ الملفات...');
      E.addMsg('نحفظ ملفاتك أولاً...', 'info');
      var saved = await TicoEditor.editor.saveAllFiles(true);
      E.addMsg(saved ? 'تم حفظ الملفات' : 'تعذر حفظ بعض الملفات', saved ? 'success' : 'error');

      var names = Object.keys(TicoEditor.state.files);
      if (names.length === 0) {
        E.addMsg('لا توجد ملفات للتصدير', 'error');
        E.showResult(false, 'لا يوجد محتوى', 'المشروع لا يحتوي على ملفات.');
        return;
      }

      var enc = new TextEncoder();
      var entries = names.map(function(fn){
        var safe = String(fn).replace(/[\\/]/g, '_').replace(/\.\.+/g, '.');
        return { name: safe, data: enc.encode(TicoEditor.state.files[fn] || '') };
      });
      var totalBytes = entries.reduce(function(s, e){ return s + e.data.length; }, 0);
      E.setProgress(30, 'جاري تجهيز الملفات...');
      E.addMsg('عدد الملفات: ' + n(entries.length) + ' — الحجم: ' + n(totalBytes) + ' بايت', 'info');
      await E.sleep(200);

      var format = opts.format;
      try {
        // ----- ملفات منفصلة (تنزيل متعدد) -----
        if (format === 'files') {
          lastFilesBundle = entries;
          E.setProgress(60, 'جاري تنزيل الملفات...');
          await E.downloadSeparateFiles(entries);
          TicoEditor.state.lastBuiltBlob = null;
          TicoEditor.state.lastBuiltFileName = opts.name;
          E.setProgress(100, 'اكتمل التصدير');
          E.addMsg('تم تنزيل ' + n(entries.length) + ' ملف', 'success');
          E.showResult(true, 'تم التصدير', 'نُزّلت ملفات المشروع. إذا لم تظهر كلها، اسمح للموقع بتنزيل عدة ملفات ثم اضغط "تنزيل".');
          E.logExport('folder', 'success', totalBytes, null);
          return;
        }

        // ----- أرشيف -----
        var blob, filename;
        if (format === 'targz') {
          E.setProgress(55, 'جاري إنشاء الأرشيف...');
          var tar = await buildTar(opts.name, entries);
          E.setProgress(75, 'جاري الضغط...');
          var gz = await streamTransform(tar, 'gzip');
          if (gz) { blob = new Blob([gz], { type: 'application/gzip' }); filename = opts.name + '.tar.gz'; }
          else {
            blob = new Blob([tar], { type: 'application/x-tar' }); filename = opts.name + '.tar';
            E.addMsg('متصفحك لا يدعم الضغط، لذلك أنشأنا TAR بدون ضغط', 'info');
          }
        } else {
          E.setProgress(55, 'جاري إنشاء ZIP...');
          var zipEntries = entries.map(function(e){ return { name: opts.name + '/' + e.name, data: e.data }; });
          blob = await buildZip(zipEntries);
          filename = opts.name + '.zip';
        }
        TicoEditor.state.lastBuiltBlob = blob;
        TicoEditor.state.lastBuiltFileName = filename;
        E.setProgress(100, 'اكتمل التصدير');
        E.addMsg('حجم الأرشيف: ' + n(blob.size) + ' بايت', 'success');
        E.showResult(true, 'تم التصدير بنجاح', 'الملف "' + filename + '" جاهز، اضغط "تنزيل".');
        E.logExport('folder', 'success', blob.size, null);
      } catch(err) {
        console.error('[Export] folder:', err);
        E.setProgress(100, 'فشل التصدير');
        E.addMsg('خطأ: ' + (err && err.message ? err.message : err), 'error');
        E.showResult(false, 'فشل التصدير', 'لم نستطع تجهيز ملفات المشروع. حاول مرة أخرى.');
        E.logExport('folder', 'failed', 0, err && err.message);
      }
    },

    /** ينزّل كل ملف على حدة بفاصل قصير حتى لا يحجبها المتصفح */
    downloadSeparateFiles: async function(entries){
      for (var i = 0; i < entries.length; i++) {
        triggerDownload(new Blob([entries[i].data], { type: 'application/octet-stream' }), entries[i].name);
        await TicoEditor.exportMod.sleep(450);
      }
    },

    /* ===================== LOG EXPORT ===================== */
    logExport: async function(type, status, fileSize, errorMsg){
      try {
        await TicoEditor.api('exports/log', {
          method: 'POST',
          body: {
            project_id: null,
            project_name: TicoEditor.state.projectName || '',
            type: type,
            file_size: fileSize || 0,
            file_name: TicoEditor.state.lastBuiltFileName || '',
            status: status,
            error_message: errorMsg || null
          }
        });
      } catch(e) {
        console.warn('[Export] log failed:', e);
      }
    },

    downloadBuiltFile: function(){
      var type = TicoEditor.state.currentBuildType;
      if (type === 'apk') {
        var url = TicoEditor.state.lastBuiltHtml;
        // أمني: لا نفتح إلا روابط محرك البناء
        var base = String(TicoEditor.const.API_BASE_URL || '').replace(/\/+$/, '');
        if (url && String(url).indexOf(base + '/') === 0) {
          // التنقل المباشر لا يحظره مانع النوافذ على الهاتف
          window.location.assign(url);
        } else {
          TicoEditor.toast('رابط التحميل غير صالح', 'error');
        }
        return;
      }
      if (type === 'folder') {
        if (lastFilesBundle && !TicoEditor.state.lastBuiltBlob) {
          TicoEditor.exportMod.downloadSeparateFiles(lastFilesBundle);
          return;
        }
        var blob = TicoEditor.state.lastBuiltBlob;
        if (!blob) { TicoEditor.toast('لا يوجد ملف', 'error'); return; }
        triggerDownload(blob, TicoEditor.state.lastBuiltFileName || 'project.zip');
        TicoEditor.toast('تم تحميل الملف', 'success');
        return;
      }
      if (!TicoEditor.state.lastBuiltHtml) { TicoEditor.toast('لا يوجد ملف', 'error'); return; }
      try {
        triggerDownload(new Blob([TicoEditor.state.lastBuiltHtml], { type: 'text/html;charset=utf-8' }),
          TicoEditor.state.lastBuiltFileName || 'index.html');
        TicoEditor.toast('تم تحميل الملف', 'success');
      } catch(e) { TicoEditor.toast('فشل التحميل', 'error'); }
    },

    /* ===================== BUILD WINDOW ===================== */
    addMsg: function(text, type){
      var box = el('buildMessages');
      if (!box) return;
      var div = document.createElement('div');
      div.className = 'msg ' + (type || 'info');
      var time = document.createElement('span');
      time.className = 'time';
      time.textContent = '[' + TicoEditor.formatTime() + ']';
      div.appendChild(time);
      div.appendChild(document.createTextNode(' ' + TicoEditor.convertDigits(text)));
      box.appendChild(div);
      box.scrollTop = box.scrollHeight;
    },

    setProgress: function(percent, text){
      var fill = el('buildProgressFill');
      var lbl = el('buildProgressPercent');
      var st = el('buildStatusText');
      var p = Math.min(100, Math.max(0, Math.round(percent) || 0));
      if (fill) fill.style.width = p + '%';
      if (lbl) lbl.textContent = n(p) + '%';
      if (text && st) st.textContent = text;
    },

    resetBuildWindow: function(){
      var icon = el('buildStatusIcon');
      var msgs = el('buildMessages');
      var result = el('buildResult');
      var dl = el('buildDownloadBtn');
      var share = el('buildShareBtn');
      var cancel = el('buildCancelBtn');
      var retry = el('buildRetryBtn');
      if (icon) {
        icon.classList.remove('success', 'error');
        icon.classList.add('loading');
        icon.innerHTML = '<span class="status-circle"><i data-lucide="loader-2"></i></span>';
      }
      if (msgs) msgs.innerHTML = '<div class="msg info"><span class="time">[' + TicoEditor.formatTime() + ']</span> جاهز لبدء العملية.</div>';
      var fill = el('buildProgressFill');
      var pct = el('buildProgressPercent');
      var st = el('buildStatusText');
      if (fill) fill.style.width = '0%';
      if (pct) pct.textContent = n(0) + '%';
      if (st) st.textContent = 'في الانتظار...';
      if (result) result.classList.remove('show');
      if (dl) dl.style.display = 'none';
      if (share) share.style.display = 'none';
      if (cancel) {
        cancel.style.display = 'none';
        cancel.disabled = false;
        cancel.innerHTML = '<i data-lucide="x-circle"></i><span>إلغاء البناء</span>';
      }
      if (retry) retry.style.display = 'none';
      TicoEditor.state.buildAbortRequested = false;
      TicoEditor.refreshIcons();
    },

    openBuildWindow: function(type){
      var titles = { apk: 'بناء ملف APK', folder: 'تصدير حزمة المشروع', html: 'تصدير ملف HTML' };
      TicoEditor.state.currentBuildType = type || 'html';
      TicoEditor.state.lastBuiltHtml = null;
      TicoEditor.state.lastBuiltBlob = null;
      var title = el('buildPanelTitleText');
      if (title) title.textContent = titles[type] || titles.html;
      TicoEditor.modal.open('buildOverlay');
      TicoEditor.exportMod.resetBuildWindow();
      TicoEditor.modal.close('exportModal');
    },

    closeBuildWindow: async function(){
      var E = TicoEditor.exportMod;
      if (TicoEditor.state.isBuilding) {
        await E.cancelBuild(true);
        return;
      }
      TicoEditor.modal.close('buildOverlay');
    },

    showResult: function(success, title, desc, options){
      options = options || {};
      var result = el('buildResult');
      var rt = el('resultTitle');
      var rd = el('resultDesc');
      var icon = el('buildStatusIcon');
      var st = el('buildStatusText');
      var dl = el('buildDownloadBtn');
      var share = el('buildShareBtn');
      var cancel = el('buildCancelBtn');
      var retry = el('buildRetryBtn');

      if (result) result.classList.add('show');
      if (rt) rt.textContent = title;
      if (rd) rd.textContent = desc;
      if (icon) {
        icon.classList.remove('success', 'error', 'loading');
        if (success) {
          icon.classList.add('success');
          icon.innerHTML = '<span class="status-circle"><i data-lucide="check-circle-2"></i></span>';
          if (st) st.textContent = 'تم بنجاح';
          if (dl) dl.style.display = options.hideDownload ? 'none' : 'inline-flex';
          if (share) share.style.display = options.hideDownload || TicoEditor.state.currentBuildType === 'folder' ? 'none' : 'inline-flex';
          if (cancel) cancel.style.display = 'none';
          if (retry) retry.style.display = 'none';
        } else {
          icon.classList.add('error');
          icon.innerHTML = '<span class="status-circle"><i data-lucide="x-circle"></i></span>';
          if (st) st.textContent = 'فشلت العملية';
          if (dl) dl.style.display = 'none';
          if (share) share.style.display = 'none';
          if (cancel) cancel.style.display = 'none';
          if (retry) retry.style.display = options.noRetry ? 'none' : 'inline-flex';
        }
      }
      TicoEditor.refreshIcons();
    },

    retryBuild: async function(){
      var E = TicoEditor.exportMod;
      var type = TicoEditor.state.currentBuildType;
      if (type === 'apk') { E.beginApkFlow(true); return; }
      if (type === 'folder') {
        if (!lastFolderOpts) return;
        E.runFolderExport(lastFolderOpts);
        return;
      }
      E.exportFullHTML();
    },

    /* ===================== APK FLOW: تحقق → (نفاد نقاط | تأكيد) → بناء ===================== */
    collectApkInputs: function(){
      var appName = (el('appName') ? el('appName').value : '').trim();
      var pkg = (el('packageName') ? el('packageName').value : '').trim();
      var version = (el('appVersion') ? el('appVersion').value : '1.0.0').trim() || '1.0.0';
      var offline = !!(el('featOffline') && el('featOffline').checked);
      var watermark = !!(el('featWatermark') ? el('featWatermark').checked : true);
      return { appName: appName, pkg: pkg, version: version, offline: offline, watermark: watermark };
    },

    beginApkFlow: function(isRetry){
      var E = TicoEditor.exportMod;
      if (TicoEditor.state.isBuilding) return;
      if (TicoEditor.state.currentFile && TicoEditor.editor.view) {
        TicoEditor.state.files[TicoEditor.state.currentFile] = TicoEditor.editor.getContent();
      }

      var inp = E.collectApkInputs();
      var appName = inp.appName || TicoEditor.state.projectName || 'تطبيق تيكو';
      var pkg = inp.pkg || TicoEditor.generatePackageNameFromProject(TicoEditor.state.projectName);

      if (appName.length > 60) { TicoEditor.toast('اسم التطبيق طويل (الحد 60 حرفاً)', 'error'); return; }
      var agreeEl = el('agreeTerms');
      if (agreeEl && !agreeEl.checked) {
        var er = el('agreeError'); if (er) er.hidden = false;
        E.showApkPane(2);
        TicoEditor.toast('وافق على الشروط وسياسة الخصوصية لمتابعة البناء', 'error');
        return;
      }
      if (!verRules(inp.version).every(function(r){ return r.ok; })) { E.showApkPane(0); TicoEditor.toast('إصدار التطبيق غير صحيح', 'error'); return; }
      // الميزات المدفوعة (يتحقق منها الخادم أيضاً)
      var paidUser = TicoEditor.points.isPaidPlan();
      var offline = paidUser ? inp.offline : false;
      var watermark = paidUser ? inp.watermark : true;
      if (!PACKAGE_RE.test(pkg) || pkg.length > 100) {
        TicoEditor.toast('اسم الحزمة غير صحيح. اكتبه بحروف إنجليزية صغيرة مفصولة بنقاط، مثل com.ticocode.myapp', 'error', 5000);
        var pk = el('packageName'); if (pk) pk.classList.add('invalid');
        return;
      }
      var pkEl = el('packageName'); if (pkEl) pkEl.classList.remove('invalid');

      E.pendingApk = {
        appName: appName, pkg: pkg, isRetry: !!isRetry === true,
        version: inp.version, versionCode: versionCodeOf(inp.version), offline: offline, watermark: watermark
      };

      var P = TicoEditor.points;
      var cost = P.getBaseCost('apk');
      if (!P.isUnlimited() && cost > 0 && !P.canAfford(cost)) {
        E.showNoPoints(cost);
        return;
      }
      E.showBuildConfirm(cost);
    },

    /** نافذة تأكيد التصنيع: عدد النقاط + الاسترداد + الأيقونة الافتراضية */
    showBuildConfirm: function(cost){
      var P = TicoEditor.points;
      var paid = P.isUnlimited();
      var box = el('bcDetails');
      var pending = TicoEditor.exportMod.pendingApk || {};
      if (!box) return;

      var hasIcon = !!TicoEditor.state.currentIconDataUrl;
      var html = '';
      html += '<div class="bc-app"><i data-lucide="smartphone"></i><div><b>' + TicoEditor.escapeHtml(pending.appName || '') + '</b><span dir="ltr">' + TicoEditor.escapeHtml(pending.pkg || '') + '</span></div></div>';

      if (paid) {
        html += '<div class="bc-cost paid"><i data-lucide="infinity"></i><div><b>هذا البناء بدون نقاط</b><span>خطة Business لا تخصم شيئاً من رصيدك.</span></div></div>';
      } else {
        var after = Math.max(0, P.balance.gold - cost);
        html += '<div class="bc-cost"><i data-lucide="coins"></i><div><b>سيُخصم ' + pointsWord(cost) + ' من رصيدك</b><span>رصيدك الآن <b>' + n(P.balance.gold) + '</b>، وبعد الخصم <b>' + n(after) + '</b>.</span></div></div>';
        html += '<div class="bc-note ok"><i data-lucide="shield-check"></i><span>إذا فشل البناء أو ألغيته، <b>تعود النقاط إلى رصيدك تلقائياً</b>.</span></div>';
      }
      if (!hasIcon) {
        html += '<div class="bc-note"><i data-lucide="image"></i><span>لم تختر أيقونة، لذلك سنستخدم <b>الأيقونة الافتراضية</b> لمحرك البناء.</span></div>';
      }

      box.innerHTML = html;
      var ok = el('buildConfirmOk');
      if (ok) ok.innerHTML = '<i data-lucide="rocket"></i><span>' + (paid ? 'موافق، ابدأ البناء' : 'موافق، اخصم ' + pointsWord(cost) + ' وابدأ') + '</span>';
      TicoEditor.refreshIcons();
      TicoEditor.modal.open('buildConfirmOverlay');
    },

    cancelBuildConfirm: function(){
      TicoEditor.modal.close('buildConfirmOverlay');
    },

    confirmBuildProceed: async function(){
      var E = TicoEditor.exportMod;
      TicoEditor.modal.close('buildConfirmOverlay');
      var pending = E.pendingApk;
      if (!pending || TicoEditor.state.isBuilding) return;

      var ls = TicoEditor.state.lastExportState;
      ls.appName = pending.appName;
      ls.packageName = pending.pkg;
      ls.version = pending.version;
      ls.offline = pending.offline;
      ls.watermark = pending.watermark;
      ls.iconDataUrl = TicoEditor.state.currentIconDataUrl;
      var iconInput = el('iconFile');
      ls.iconFileName = iconInput && iconInput.files && iconInput.files[0] ? iconInput.files[0].name : (ls.iconFileName || '');
      try { localStorage.setItem('lastExportState_' + TicoEditor.state.projectIdentifier, JSON.stringify(ls)); } catch(e){}

      E.openBuildWindow('apk');
      E.setProgress(3, 'جاري حفظ الملفات...');
      E.addMsg('حفظ جميع الملفات قبل بناء APK...', 'info');
      var saved = await TicoEditor.editor.saveAllFiles(true);
      E.addMsg(saved ? 'تم حفظ الملفات' : 'تعذر حفظ بعض الملفات', saved ? 'success' : 'error');
      await E.sleep(300);
      E.startApkBuild(pending.appName, pending.pkg);
    },

    /** نافذة نفاد النقاط + ترقية */
    showNoPoints: function(required){
      var P = TicoEditor.points;
      var body = el('noPointsBody');
      if (!body) return;
      var esc = TicoEditor.escapeHtml;
      var target = P.getUpgradeTarget();
      var refill = P.nextRefillDate();
      var html = '';
      html += '<div class="confirm-box">';
      html += '<span class="big-icon danger"><i data-lucide="coins"></i></span>';
      html += '<h3>رصيدك لا يكفي</h3>';
      html += '<p>هذا البناء يحتاج <b>' + pointsWord(required) + '</b>، ورصيدك الآن <b>' + n(P.balance.gold) + '</b>.</p>';
      if (P.getUserPlan() === 'pro') {
        html += '<p>سنضيف لك ' + n(P.balance.weekly_gold) + ' نقطة يوم الأحد القادم (<b>' + esc(TicoEditor.formatDate(refill)) + '</b>). وإذا كنت تبني كثيراً، فخطة <b>Business</b> بلا نقاط.</p>';
      } else {
        html += '<p>سنضيف لك ' + n(P.balance.weekly_gold) + ' نقاط يوم الأحد القادم (<b>' + esc(TicoEditor.formatDate(refill)) + '</b>). أو ارقَ إلى <b>Pro</b> لتحصل على 20 نقطة كل أسبوع وتجمع حتى 60.</p>';
      }
      html += '<div class="confirm-actions stack">';
      if (target) html += '<button type="button" class="btn btn-accent" id="npUpgradeBtn"><i data-lucide="crown"></i> ' + esc(target.label) + '</button>';
      html += '<button type="button" class="btn btn-secondary" id="npPointsBtn"><i data-lucide="coins"></i> رصيدي وتفاصيله</button>';
      html += '<button type="button" class="btn btn-secondary" id="npCloseBtn"><i data-lucide="x"></i> إغلاق</button>';
      html += '</div></div>';
      body.innerHTML = html;
      TicoEditor.refreshIcons();

      var up = el('npUpgradeBtn');
      if (up) up.addEventListener('click', function(){ window.open(TicoEditor.const.SUBSCRIPTION_URL, '_blank', 'noopener'); });
      var pt = el('npPointsBtn');
      if (pt) pt.addEventListener('click', function(){ TicoEditor.exportMod.closeNoPoints(); P.openModal(); });
      var cl = el('npCloseBtn');
      if (cl) cl.addEventListener('click', TicoEditor.exportMod.closeNoPoints);
      TicoEditor.modal.open('noPointsOverlay');
    },

    closeNoPoints: function(){
      TicoEditor.modal.close('noPointsOverlay');
    },

    /* ===================== APK BUILD ===================== */
    finishBuild: function(){
      TicoEditor.state.isBuilding = false;
      TicoEditor.state.currentTaskId = null;
      if (TicoEditor.state.pollInterval) {
        clearInterval(TicoEditor.state.pollInterval);
        TicoEditor.state.pollInterval = null;
      }
    },

    startApkBuild: async function(appName, pkg){
      var E = TicoEditor.exportMod;
      if (TicoEditor.state.isBuilding) return;
      TicoEditor.state.isBuilding = true;
      TicoEditor.state.buildAbortRequested = false;
      currentSpend = null;

      var htmlC = TicoEditor.state.files['index.html'] || '';
      var cssC = TicoEditor.state.files['style.css'] || '';
      var jsC = TicoEditor.state.files['script.js'] || '';

      E.resetBuildWindowKeepLog();

      if (!htmlC && !cssC && !jsC) {
        E.addMsg('لا يوجد كود لبناء التطبيق.', 'error');
        E.showResult(false, 'لا يوجد محتوى', 'ملفاتك فارغة.', { noRetry: true });
        E.finishBuild();
        return;
      }

      // 🔴 الخطوة 1: الخصم (الخادم يقرر: Free يُخصم، Pro/Business بدون خصم)
      var P = TicoEditor.points;
      var baseCost = P.getBaseCost('apk');
      if (baseCost > 0) {
        E.addMsg(P.isUnlimited() ? 'جاري التحقق من خطتك...' : 'جاري خصم ' + pointsWord(baseCost) + '...', 'info');
        var spendRes = await P.spend(baseCost, 'spend_apk', {
          project_identifier: TicoEditor.state.projectIdentifier,
          details: 'build: ' + String(appName).substring(0, 60),
          features: { offline: !!(E.pendingApk && E.pendingApk.offline), watermark: !(E.pendingApk && E.pendingApk.watermark === false) }
        });
        if (!spendRes.success) {
          var reason = spendRes.reason || 'unknown';
          if (reason === 'insufficient_balance') {
            E.finishBuild();
            TicoEditor.modal.close('buildOverlay');
            await P.load();
            E.showNoPoints(baseCost);
            return;
          }
          var userMsg = 'حدث خطأ غير متوقع (' + reason + ')';
          if (reason === 'fair_use_limit') userMsg = spendRes.message || 'وصلت إلى حد الاستخدام العادل اليومي. حاول لاحقاً أو تواصل معنا.';
          if (reason === 'paid_feature') userMsg = spendRes.message || 'هذه الميزة للخطط المدفوعة فقط.';
          if (reason === 'network_error') userMsg = 'تعذر الاتصال بالخادم. تحقق من الإنترنت. لم نخصم أي نقاط.';
          else if (reason === 'api_error') userMsg = 'حدث خطأ في الخادم. لم نخصم أي نقاط، حاول مرة أخرى.';
          else if (reason === 'account_banned') userMsg = 'حسابك محظور ولا يمكنك البناء.';
          E.addMsg(userMsg, 'error');
          E.showResult(false, 'لم نستطع البدء', userMsg);
          E.finishBuild();
          return;
        }
        if (!spendRes.no_op && spendRes.spend_id) {
          currentSpend = { id: spendRes.spend_id, amount: baseCost, refunded: false };
          E.addMsg('تم خصم ' + pointsWord(baseCost) + '. رصيدك الآن ' + n(P.balance.gold) + '. وإذا فشل البناء نعيدها لك.', 'success');
        } else {
          E.addMsg('هذا البناء بدون نقاط في خطتك.', 'success');
        }
      }

      if (TicoEditor.state.buildAbortRequested) { await E.refundIfNeeded('cancelled'); E.finishBuild(); return; }

      // 🔴 الخطوة 2: الأيقونة
      var iconBase64 = TicoEditor.state.currentIconDataUrl || null;
      var iconInput = el('iconFile');
      if (iconInput && iconInput.files && iconInput.files[0] && !iconBase64) {
        try {
          iconBase64 = await new Promise(function(resolve, reject){
            var reader = new FileReader();
            reader.onload = function(e){ resolve(e.target.result); };
            reader.onerror = function(){ reject(new Error('تعذر قراءة الأيقونة')); };
            reader.readAsDataURL(iconInput.files[0]);
          });
          TicoEditor.state.currentIconDataUrl = iconBase64;
        } catch(e) { iconBase64 = null; }
      }
      if (!iconBase64) E.addMsg('لم تختر أيقونة، سنستخدم الأيقونة الافتراضية.', 'info');

      E.sendApkRequest(appName, pkg, htmlC, cssC, jsC, iconBase64);
    },

    /** يعيد تهيئة أزرار نافذة البناء دون مسح السجل (بعد إعادة المحاولة) */
    resetBuildWindowKeepLog: function(){
      var result = el('buildResult');
      var dl = el('buildDownloadBtn');
      var share = el('buildShareBtn');
      var retry = el('buildRetryBtn');
      if (result) result.classList.remove('show');
      if (dl) dl.style.display = 'none';
      if (share) share.style.display = 'none';
      if (retry) retry.style.display = 'none';
    },

    sendApkRequest: function(appName, pkg, htmlC, cssC, jsC, icon){
      var E = TicoEditor.exportMod;
      TicoEditor.state.buildAbortRequested = false;

      var cancel = el('buildCancelBtn');
      var iconEl = el('buildStatusIcon');
      if (cancel) { cancel.style.display = 'inline-flex'; cancel.disabled = false; cancel.innerHTML = '<i data-lucide="x-circle"></i><span>إلغاء البناء</span>'; }
      if (iconEl) {
        iconEl.classList.remove('success', 'error');
        iconEl.classList.add('loading');
        iconEl.innerHTML = '<span class="status-circle"><i data-lucide="loader-2"></i></span>';
      }
      TicoEditor.refreshIcons();
      E.setProgress(0, 'جاري الاتصال بالخادم...');
      E.addMsg('نرسل طلب البناء...', 'info');

      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = controller ? setTimeout(function(){ controller.abort(); }, 60000) : null;

      fetch(TicoEditor.const.API_BASE_URL + 'build', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          app_name: appName, package_name: pkg,
          version_name: (E.pendingApk && E.pendingApk.version) || '1.0.0',
          version_code: (E.pendingApk && E.pendingApk.versionCode) || 10000,
          offline: !!(E.pendingApk && E.pendingApk.offline),
          watermark: !(E.pendingApk && E.pendingApk.watermark === false),
          terms_accepted: true,
          html: htmlC, css: cssC, js: jsC, icon: icon || ''
        })
      })
      .then(function(r){
        if (!r.ok) throw new Error('رد غير متوقع من الخادم (' + r.status + ')');
        return r.json();
      })
      .then(function(data){
        if (timer) clearTimeout(timer);
        if (TicoEditor.state.buildAbortRequested) {
          // أُلغي أثناء الإرسال: ألغِ المهمة التي أُنشئت للتو حتى لا تستمر دون علمنا
          if (data && data.task_id) {
            try { fetch(TicoEditor.const.API_BASE_URL + 'build/cancel/' + encodeURIComponent(data.task_id), { method: 'POST' }); } catch(e){}
          }
          return;
        }
        if (data && data.task_id) {
          TicoEditor.state.currentTaskId = data.task_id;
          E.addMsg('استلمنا الطلب، وبدأ البناء...', 'success');
          E.setProgress(5, 'جاري التجميع...');
          E.startPolling(data.task_id);
        } else {
          throw new Error((data && data.error) || 'فشل بدء البناء');
        }
      })
      .catch(async function(err){
        if (timer) clearTimeout(timer);
        if (TicoEditor.state.buildAbortRequested) return;
        var msg = err && err.name === 'AbortError' ? 'انتهت مهلة الاتصال بمحرك البناء' : (err && err.message) || 'خطأ غير معروف';
        E.addMsg('فشل بدء البناء: ' + msg, 'error');
        E.finishBuild();
        await E.refundIfNeeded('build_start_failed');
        E.showResult(false, 'فشل البدء', 'حدث خطأ أثناء بدء البناء.');
        E.logExport('apk', 'failed', 0, msg);
      });
    },

    startPolling: function(taskId){
      var E = TicoEditor.exportMod;
      if (TicoEditor.state.pollInterval) clearInterval(TicoEditor.state.pollInterval);
      var startedAt = Date.now();
      var errors = 0;
      var polling = false;

      async function failBuild(title, desc, logMsg, reason){
        E.finishBuild();
        E.addMsg(logMsg, 'error');
        await E.refundIfNeeded(reason);
        E.showResult(false, title, desc);
        E.logExport('apk', 'failed', 0, logMsg);
      }

      TicoEditor.state.pollInterval = setInterval(function(){
        if (TicoEditor.state.buildAbortRequested) {
          clearInterval(TicoEditor.state.pollInterval);
          TicoEditor.state.pollInterval = null;
          return;
        }
        if (polling) return;
        if (Date.now() - startedAt > POLL_MAX_MS) {
          failBuild('انتهت المهلة', 'استغرق البناء وقتاً أطول من المعتاد.', 'انتهت مهلة البناء', 'build_timeout');
          return;
        }
        polling = true;
        fetch(TicoEditor.const.API_BASE_URL + 'build/status_poll/' + encodeURIComponent(taskId))
          .then(function(r){
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          })
          .then(function(data){
            errors = 0;
            if (TicoEditor.state.buildAbortRequested) return;
            var list = (data && data.messages) || [];
            for (var i = 0; i < list.length; i++) {
              var msg = list[i];
              if (msg.progress !== undefined) {
                E.setProgress(Math.min(100, Number(msg.progress) || 0), msg.message || 'جاري العمل...');
              }
              if (msg.message) {
                var safe = String(msg.message).replace(/\/[^\s]+/g, '...');
                E.addMsg(safe, 'info');
              }
              if (msg.finished) {
                E.finishBuild();
                if (msg.result && msg.result.status === 'success') {
                  var fn = String(msg.result.filename || '');
                  var base = String(TicoEditor.const.API_BASE_URL).replace(/\/+$/, '');
                  var url = base + '/download/' + encodeURIComponent(fn);
                  TicoEditor.state.lastBuiltHtml = url;
                  TicoEditor.state.lastBuiltFileName = fn;
                  E.addMsg('تم البناء بنجاح!', 'success');
                  E.setProgress(100, 'اكتمل البناء!');
                  E.showResult(true, 'تم البناء بنجاح', 'يمكنك تنزيل ملف APK الآن.');
                  if (currentSpend) currentSpend.refunded = true; // مؤكد — لا استرداد
                  TicoEditor.points.refresh();
                  E.logExport('apk', 'success', 0, null);
                } else if (msg.result && msg.result.status === 'error') {
                  var errMsg = msg.result.message || 'حدث خطأ أثناء البناء';
                  E.addMsg(errMsg, 'error');
                  E.refundIfNeeded('build_failed').then(function(){
                    E.showResult(false, 'فشل البناء', 'حدث خطأ أثناء البناء.');
                  });
                  E.logExport('apk', 'failed', 0, errMsg);
                } else {
                  E.addMsg('انتهت العملية بدون نتيجة', 'error');
                  E.refundIfNeeded('unknown_result').then(function(){
                    E.showResult(false, 'نتيجة غير واضحة', 'لم تصلنا نتيجة البناء.');
                  });
                  E.logExport('apk', 'failed', 0, 'unknown_result');
                }
                break;
              }
            }
          })
          .catch(function(e){
            console.error('Polling:', e);
            errors++;
            if (errors >= POLL_MAX_ERRORS && TicoEditor.state.isBuilding) {
              failBuild('انقطع الاتصال', 'لم نستطع متابعة حالة البناء.', 'تعذر الاتصال بمحرك البناء لفترة طويلة', 'poll_failed');
            }
          })
          .finally(function(){ polling = false; });
      }, POLL_INTERVAL_MS);
    },

    refundIfNeeded: async function(reason){
      if (!currentSpend || currentSpend.refunded) return;
      var E = TicoEditor.exportMod;
      var spend = currentSpend;
      spend.refunded = true; // قفل محلي فوري لمنع طلبين متزامنين
      E.addMsg('نعيد ' + pointsWord(spend.amount) + ' إلى رصيدك...', 'info');
      var res = await TicoEditor.points.refund(spend.id, reason);
      if (res && res.success) {
        E.addMsg('أعدنا ' + pointsWord(spend.amount) + '. رصيدك الآن ' + n(TicoEditor.points.balance.gold), 'success');
      } else {
        spend.refunded = false; // فشل الاسترداد — يُسمح بمحاولة أخرى
        E.addMsg('لم نستطع إعادة النقاط تلقائياً. إذا لم تعد خلال دقائق، تواصل معنا.', 'error');
      }
    },

    /**
     * @param {boolean} closeAfter إغلاق نافذة البناء بعد الإلغاء (زر X / ESC)
     */
    cancelBuild: async function(closeAfter){
      var E = TicoEditor.exportMod;
      if (!TicoEditor.state.isBuilding) {
        if (closeAfter) TicoEditor.modal.close('buildOverlay');
        return;
      }
      TicoEditor.state.buildAbortRequested = true;
      var btn = el('buildCancelBtn');
      if (btn) { btn.disabled = true; btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i><span>جاري الإلغاء...</span>'; }
      TicoEditor.refreshIcons();
      E.addMsg('نلغي البناء...', 'info');

      var taskId = TicoEditor.state.currentTaskId;
      if (TicoEditor.state.pollInterval) { clearInterval(TicoEditor.state.pollInterval); TicoEditor.state.pollInterval = null; }
      if (taskId) {
        try {
          var res = await fetch(TicoEditor.const.API_BASE_URL + 'build/cancel/' + encodeURIComponent(taskId), { method: 'POST' });
          var data = null;
          try { data = await res.json(); } catch(e){}
          E.addMsg((data && data.message) || 'تم الإلغاء', 'success');
        } catch(err) {
          E.addMsg('لم نستطع إبلاغ محرك البناء بالإلغاء، لكننا أوقفنا المتابعة.', 'info');
        }
      }
      E.finishBuild();
      E.setProgress(0, 'تم الإلغاء');
      await E.refundIfNeeded('cancelled');
      E.logExport('apk', 'failed', 0, 'cancelled');
      if (closeAfter) {
        TicoEditor.modal.close('buildOverlay');
        TicoEditor.toast('تم إلغاء البناء' + (currentSpend && currentSpend.refunded ? ' وأعدنا النقاط' : ''), 'info');
      } else {
        E.showResult(false, 'تم الإلغاء', 'تم إلغاء عملية البناء.');
      }
    },

    sleep: function(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
  };

  console.log('[TicoEditor] 08-export loaded');
})();