/**
 * admin-projects.js — صفحة المشاريع + التفاصيل + التعديل + الحظر + المشروع الجماعي
 */
(function(){
  'use strict';
  var A = window.Admin;

  var S = { search: '', filter: 'all', sort: 'newest', page: 1, limit: 25, owner: '' };

  function buildPreview(files) {
    var html = files['index.html'] || '', css = files['style.css'] || '', js = files['script.js'] || '';
    var style = '<style>\n' + css + '\n</style>', script = '<script>\n' + js + '\n<\/script>';
    var out = html;
    if (out.indexOf('</head>') !== -1) out = out.replace('</head>', function() { return style + '\n</head>'; });
    else out = '<!DOCTYPE html><html><head><meta charset="UTF-8">' + style + '</head><body>' + out + '</body></html>';
    if (out.indexOf('</body>') !== -1) out = out.replace('</body>', function() { return script + '\n</body>'; });
    else out += script;
    return out;
  }

  function previewFrame(files) {
    var f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups');
    f.className = 'adm-preview';
    f.srcdoc = buildPreview(files);
    return f;
  }

  function download(name, content, type) {
    var url = URL.createObjectURL(new Blob([content], { type: (type || 'text/plain') + ';charset=utf-8' }));
    var a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
    document.body.removeChild(a); setTimeout(function() { URL.revokeObjectURL(url); }, 3000);
  }

  function srcBadge(p) {
    if (p.source === 'import') return '<span class="adm-chip blue"><i data-lucide="file-code-2"></i> مستورد ' + A.esc(String(p.source_ext || 'html').toUpperCase()) + '</span>';
    if (p.source === 'admin_gift') return '<span class="adm-chip purple"><i data-lucide="gift"></i> هدية</span>';
    return '';
  }

  /* ============================================================
     القائمة
     ============================================================ */
  A.pages.projects = {
    render: function(main) {
      main.innerHTML =
        '<div class="adm-page-head"><div><h1>المشاريع</h1><p id="prSub">كل مشاريع المستخدمين</p></div>' +
          '<div class="adm-head-actions"><button class="adm-btn primary" id="prGroup"><i data-lucide="gift"></i> مشروع جماعي</button></div></div>' +
        '<div class="adm-toolbar">' +
          '<div class="adm-search"><i data-lucide="search"></i><input id="prSearch" type="search" placeholder="ابحث باسم المشروع أو المعرف أو المالك..." value="' + A.esc(S.search) + '" /></div>' +
          '<select id="prFilter" class="adm-select"><option value="all">كل المشاريع</option><option value="banned">المحظورة</option><option value="imported">المستوردة</option><option value="gift">الهدايا</option><option value="new">جديدة (7 أيام)</option></select>' +
          '<select id="prSort" class="adm-select"><option value="newest">الأحدث</option><option value="oldest">الأقدم</option><option value="name">الاسم</option><option value="size">الحجم</option><option value="files">عدد الملفات</option><option value="saved">آخر حفظ</option></select>' +
        '</div><div id="prList"></div>';
      A.$('#prFilter').value = S.filter; A.$('#prSort').value = S.sort;
      A.icons();
      A.$('#prSearch').addEventListener('input', A.debounce(function() { S.search = this.value.trim(); S.page = 1; load(); }, 300));
      A.$('#prFilter').addEventListener('change', function() { S.filter = this.value; S.page = 1; load(); });
      A.$('#prSort').addEventListener('change', function() { S.sort = this.value; S.page = 1; load(); });
      A.$('#prGroup').addEventListener('click', openGroup);
      load();
    },
    openDetail: openDetail
  };

  async function load() {
    var box = A.$('#prList'); if (!box) return;
    box.innerHTML = '<div class="adm-loading"><div class="spinner"></div></div>';
    var q = 'projects?page=' + S.page + '&limit=' + S.limit + '&filter=' + S.filter + '&sort=' + S.sort +
      (S.search ? '&search=' + encodeURIComponent(S.search) : '') + (S.owner ? '&owner=' + encodeURIComponent(S.owner) : '');
    try {
      var d = await A.a2(q);
      A.$('#prSub').textContent = A.num(d.total) + ' مشروع';
      if (!d.projects.length) { box.innerHTML = A.empty('folder', 'لا توجد مشاريع', 'جرّب تغيير البحث أو الفلتر.'); A.icons(); return; }
      var h = '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>المشروع</th><th>المالك</th><th>الملفات</th><th>الحجم</th><th>تاريخ الإنشاء</th><th>الإجراءات</th></tr></thead><tbody>';
      d.projects.forEach(function(p) {
        h += '<tr><td data-label="المشروع"><div class="adm-usercell"><span class="adm-proj-icon"><i data-lucide="folder"></i></span><div><b>' + A.esc(p.project_name) + '</b>' +
          '<small dir="ltr">#' + p.id + ' · ' + A.esc(p.project_identifier) + '</small>' + (p.is_banned ? '<span class="adm-chip red sm">محظور</span> ' : '') + srcBadge(p) + '</div></div></td>' +
          '<td data-label="المالك"><a href="#" class="adm-link" data-owner="' + A.esc(p.owner) + '">' + A.esc(p.owner) + '</a></td>' +
          '<td data-label="الملفات"><b>' + A.num(p.files_count) + '</b></td><td data-label="الحجم">' + A.bytes(p.size_bytes) + '</td>' +
          '<td data-label="تاريخ الإنشاء">' + A.date(p.created_at) + '</td>' +
          '<td data-label="الإجراءات"><div class="adm-acts">' +
            '<button class="adm-act" data-pa="view" data-id="' + p.id + '" title="تفاصيل"><i data-lucide="eye"></i></button>' +
            '<button class="adm-act" data-pa="edit" data-id="' + p.id + '" title="تعديل"><i data-lucide="pencil"></i></button>' +
            '<button class="adm-act ' + (p.is_banned ? 'ok' : 'warn') + '" data-pa="' + (p.is_banned ? 'unban' : 'ban') + '" data-id="' + p.id + '" title="' + (p.is_banned ? 'رفع الحظر' : 'حظر المشروع') + '"><i data-lucide="' + (p.is_banned ? 'shield-check' : 'ban') + '"></i></button>' +
            '<button class="adm-act danger" data-pa="delete" data-id="' + p.id + '" title="حذف"><i data-lucide="trash-2"></i></button></div></td></tr>';
      });
      h += '</tbody></table></div>' + A.pagination(d.page, d.pages, d.total);
      box.innerHTML = h; A.icons();
      A.$$('[data-pa]', box).forEach(function(b) {
        b.addEventListener('click', function() { rowAct(b.getAttribute('data-pa'), parseInt(b.getAttribute('data-id'), 10)); });
      });
      A.$$('[data-owner]', box).forEach(function(a) {
        a.addEventListener('click', async function(e) {
          e.preventDefault();
          try { var r = await A.a2('users?search=' + encodeURIComponent(a.getAttribute('data-owner')) + '&limit=5'); var u = r.users.filter(function(x) { return x.username === a.getAttribute('data-owner'); })[0]; if (u) A.pages.users.openDetail(u.id); } catch (er) { A.toast('error', er.message); }
        });
      });
      A.$$('[data-pg]', box).forEach(function(b) { b.addEventListener('click', function() { S.page = parseInt(b.getAttribute('data-pg'), 10); load(); }); });
    } catch (e) {
      box.innerHTML = A.errorBox(e.message, 'prRetry'); A.icons();
      var r = A.$('#prRetry'); if (r) r.addEventListener('click', load);
    }
  }

  function rowAct(act, id) {
    if (act === 'view') return openDetail(id);
    if (act === 'edit') return openEdit(id);
    if (act === 'ban') return openBan(id);
    if (act === 'unban') return setBan(id, false, '');
    if (act === 'delete') return delProject(id);
  }

  async function setBan(id, banned, reason) {
    try { var r = await A.a2('projects/' + id + '/ban', { method: 'POST', body: { banned: banned, reason: reason } }); A.toast('success', r.message); if (A.current === 'projects') load(); return true; }
    catch (e) { A.toast('error', e.message); return false; }
  }

  function openBan(id) {
    var m = A.modal({ title: 'حظر المشروع', icon: 'ban', size: 'sm',
      body: '<div class="adm-form"><p class="adm-note">لن يستطيع صاحب المشروع فتحه ولا حفظه حتى ترفع الحظر.</p><label>السبب (يراه المستخدم)<input id="pbReason" maxlength="300" /></label></div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn danger" id="pbSave">حظر</button>' });
    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    A.$('#pbSave', m.el).addEventListener('click', function() { A.busy(this, async function() { if (await setBan(id, true, A.$('#pbReason', m.el).value)) m.close(); }); });
  }

  function delProject(id) {
    return A.confirm({ title: 'حذف المشروع', danger: true, confirmText: 'احذف', message: 'سيُحذف المشروع وكل ملفاته من حساب صاحبه نهائياً.',
      onConfirm: async function() { await A.a2('projects/' + id + '/delete', { method: 'POST', body: {} }); A.toast('success', 'تم الحذف'); if (A.current === 'projects') load(); } });
  }

  /* ============================================================
     تعديل المشروع (كل شيء: الاسم، الوصف، المعرف، المالك)
     ============================================================ */
  async function openEdit(id, afterSave) {
    var d; try { d = await A.a2('projects/' + id); } catch (e) { return A.toast('error', e.message); }
    var p = d.project;
    var m = A.modal({ title: 'تعديل المشروع', icon: 'pencil', size: 'md',
      body: '<div class="adm-form"><label>اسم المشروع<input id="peName" maxlength="80" value="' + A.esc(p.project_name) + '" /></label>' +
        '<label>الوصف<textarea id="peDesc" rows="3" maxlength="400">' + A.esc(p.project_description || '') + '</textarea></label>' +
        '<label>المعرف (project_identifier)<input id="peId" dir="ltr" value="' + A.esc(p.project_identifier) + '" /></label>' +
        '<label>المالك (اسم المستخدم)<input id="peOwner" dir="ltr" value="' + A.esc(p.owner) + '" /></label>' +
        '<p class="adm-note warn">تغيير المعرف يُبطل الروابط القديمة للمشروع. نقل الملكية ينقل المشروع بالكامل إلى الحساب الجديد.</p></div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn primary" id="peSave">حفظ</button>' });
    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    A.$('#peSave', m.el).addEventListener('click', function() {
      A.busy(this, async function() {
        try {
          var r = await A.a2('projects/' + id + '/update', { method: 'POST', body: { project_name: A.$('#peName', m.el).value, project_description: A.$('#peDesc', m.el).value, project_identifier: A.$('#peId', m.el).value, owner: A.$('#peOwner', m.el).value } });
          A.toast('success', r.message); m.close(); if (A.current === 'projects') load(); if (afterSave) afterSave();
        } catch (e) { A.toast('error', e.message); }
      });
    });
  }

  /* ============================================================
     تفاصيل المشروع
     ============================================================ */
  async function openDetail(id) {
    var d; try { d = await A.a2('projects/' + id); } catch (e) { return A.toast('error', e.message); }
    var p = d.project, st = d.stats;
    var files = {}; d.files.forEach(function(f) { files[f.file_name] = f.file_content || ''; });
    var current = d.files.length ? d.files[0].file_name : null;

    var info = '<div class="adm-grid cols-2"><section class="adm-card sm"><div class="adm-card-head"><h3><i data-lucide="info"></i> معلومات المشروع</h3></div><dl class="adm-kv">' +
      [['الاسم', A.esc(p.project_name)], ['المعرف', '<code>#' + p.id + '</code> ' + A.esc(p.project_identifier), true], ['الوصف', A.esc(p.project_description || '—')],
       ['المالك', d.owner ? '<a href="#" class="adm-link" id="pdOwner">' + A.esc(d.owner.username) + '</a>' : A.esc(p.owner)], ['الملفات', A.num(d.files.length) + ' (' + A.bytes(d.size_bytes) + ')'],
       ['الحالة', p.is_banned ? '<span class="adm-chip red">محظور</span> ' + A.esc(p.ban_reason || '') : '<span class="adm-chip green">طبيعي</span>']]
      .map(function(r) { return '<div><dt>' + r[0] + '</dt><dd' + (r[2] ? ' dir="ltr"' : '') + '>' + r[1] + '</dd></div>'; }).join('') + '</dl>' + srcBadge(p) + '</section>' +
      '<section class="adm-card sm"><div class="adm-card-head"><h3><i data-lucide="bar-chart-3"></i> النشاط</h3></div><dl class="adm-kv">' +
      [['تاريخ الإنشاء', A.dateTime(p.created_at)], ['آخر حفظ', A.dateTime(p.last_saved_at)], ['آخر فتح', A.dateTime(st.last_opened_at)], ['آخر تصدير', A.dateTime(st.last_exported_at)],
       ['عدد مرات الفتح', A.num(st.open_count)], ['عدد التصديرات', A.num(st.export_count)], ['نقاط صُرفت عليه', A.num(st.points_spent)]]
      .map(function(r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl></section></div>';

    var body = info +
      '<div class="adm-ud-actions"><button class="adm-btn ghost" data-pd="edit"><i data-lucide="pencil"></i> تعديل المعلومات</button>' +
      '<button class="adm-btn ghost" data-pd="dl"><i data-lucide="download"></i> تنزيل HTML مدمج</button>' +
      (p.is_banned ? '<button class="adm-btn ghost" data-pd="unban"><i data-lucide="shield-check"></i> رفع الحظر</button>' : '<button class="adm-btn warn" data-pd="ban"><i data-lucide="ban"></i> حظر المشروع</button>') +
      '<button class="adm-btn danger" data-pd="del"><i data-lucide="trash-2"></i> حذف المشروع</button></div>' +
      '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="file-code-2"></i> الملفات</h3>' +
      '<div class="adm-head-actions"><button class="adm-btn ghost sm" id="pdNew"><i data-lucide="file-plus"></i> ملف جديد</button><button class="adm-btn ghost sm" id="pdPreview"><i data-lucide="play"></i> معاينة</button></div></div>' +
      '<div class="adm-files"><div class="adm-file-tabs" id="pdTabs"></div><div class="adm-file-pane"><textarea id="pdCode" class="adm-code" spellcheck="false" dir="ltr"></textarea>' +
      '<div class="adm-file-bar"><button class="adm-btn primary sm" id="pdSave"><i data-lucide="save"></i> حفظ الملف</button><button class="adm-btn ghost sm" id="pdCopy"><i data-lucide="copy"></i> نسخ</button>' +
      '<button class="adm-btn ghost sm" id="pdDl"><i data-lucide="download"></i> تنزيل</button><button class="adm-btn danger sm" id="pdDelFile"><i data-lucide="trash-2"></i> حذف الملف</button></div></div></div>' +
      '<div id="pdPrevBox" hidden></div></section>';

    var m = A.modal({ title: 'تفاصيل المشروع — ' + p.project_name, icon: 'folder-open', size: 'xl', body: body });

    var tabs = A.$('#pdTabs', m.el), code = A.$('#pdCode', m.el);
    function paintTabs() {
      var names = Object.keys(files);
      tabs.innerHTML = names.map(function(n) { return '<button class="adm-file-tab' + (n === current ? ' active' : '') + '" data-f="' + A.esc(n) + '" dir="ltr">' + A.esc(n) + '</button>'; }).join('') || '<span class="adm-muted">لا توجد ملفات</span>';
      A.$$('[data-f]', tabs).forEach(function(b) { b.addEventListener('click', function() { files[current] = code.value; current = b.getAttribute('data-f'); code.value = files[current]; paintTabs(); }); });
      code.disabled = !current; code.value = current ? files[current] : '';
    }
    paintTabs();

    function bind(sel, fn) { var el = A.$(sel, m.el); if (el) el.addEventListener('click', fn); }
    bind('#pdSave', function() { var b = this; if (!current) return; A.busy(b, async function() { try { files[current] = code.value; await A.a2('projects/' + id + '/file', { method: 'POST', body: { file_name: current, content: files[current] } }); A.toast('success', 'تم حفظ الملف'); } catch (e) { A.toast('error', e.message); } }); });
    bind('#pdCopy', async function() { try { await navigator.clipboard.writeText(code.value); A.toast('success', 'تم النسخ'); } catch (e) { code.select(); document.execCommand('copy'); A.toast('success', 'تم النسخ'); } });
    bind('#pdDl', function() { if (current) download(current, code.value); });
    bind('#pdDelFile', function() {
      if (!current) return;
      var name = current;
      A.confirm({ title: 'حذف ملف', danger: true, confirmText: 'حذف', message: 'حذف الملف <b dir="ltr">' + A.esc(name) + '</b>؟',
        onConfirm: async function() { await A.a2('projects/' + id + '/file-delete', { method: 'POST', body: { file_name: name } }); delete files[name]; current = Object.keys(files)[0] || null; paintTabs(); A.toast('success', 'تم حذف الملف'); } });
    });
    bind('#pdNew', async function() {
      var nm = await A.prompt({ title: 'ملف جديد', icon: 'file-plus', label: 'اسم الملف (مثل: page.html)', dir: 'ltr', max: 120 });
      if (!nm) return;
      if (/[\\/]|\.\./.test(nm) || files[nm] !== undefined) return A.toast('error', 'الاسم غير صالح أو مستخدم');
      if (current) files[current] = code.value;
      files[nm] = ''; current = nm; paintTabs();
    });
    bind('#pdPreview', function() {
      if (current) files[current] = code.value;
      var box = A.$('#pdPrevBox', m.el);
      if (!box.hidden) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false; box.innerHTML = '<div class="adm-prev-note">معاينة معزولة (sandbox) — لا تصل إلى حسابك.</div>';
      box.appendChild(previewFrame(files));
    });
    bind('[data-pd="edit"]', function() { openEdit(id, function() { m.close(); openDetail(id); }); });
    bind('[data-pd="dl"]', function() { if (current) files[current] = code.value; download((p.project_name || 'project') + '.html', buildPreview(files), 'text/html'); });
    bind('[data-pd="ban"]', function() { openBan(id); });
    bind('[data-pd="unban"]', async function() { if (await setBan(id, false, '')) { m.close(); openDetail(id); } });
    bind('[data-pd="del"]', async function() { if (await delProject(id)) m.close(); });
    var ow = A.$('#pdOwner', m.el);
    if (ow && d.owner) ow.addEventListener('click', function(e) { e.preventDefault(); A.pages.users.openDetail(d.owner.id); });
  }

  /* ============================================================
     مشروع جماعي: إنشاء وتوزيع
     ============================================================ */
  function openGroup() {
    var chosen = {}; // id → username
    var files = { 'index.html': '<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="UTF-8">\n<title>مشروع</title>\n</head>\n<body>\n<h1>مرحباً</h1>\n</body>\n</html>', 'style.css': '', 'script.js': '' };
    var current = 'index.html';
    var m = A.modal({ title: 'مشروع جماعي — إنشاء وتوزيع', icon: 'gift', size: 'xl',
      body:
        '<p class="adm-note">يُنشأ مشروع مستقل لكل مستخدم تختاره، فيجده في حسابه ويعدّل عليه كما يشاء (مناسب للهدايا والمشاريع التعليمية).</p>' +
        '<div class="adm-split">' +
        '<section class="adm-box"><h4><i data-lucide="file-code-2"></i> المشروع</h4><div class="adm-form">' +
          '<label>اسم المشروع<input id="gpName" maxlength="80" /></label><label>الوصف<textarea id="gpDesc" rows="2" maxlength="400"></textarea></label>' +
          '<div class="adm-seg"><button class="adm-seg-btn active" data-src="write">كتابة</button><button class="adm-seg-btn" data-src="import">استيراد من الجهاز</button></div>' +
          '<div id="gpWrite"><div class="adm-file-tabs" id="gpTabs"></div><textarea id="gpCode" class="adm-code sm" dir="ltr" spellcheck="false"></textarea>' +
            '<button class="adm-btn ghost sm" id="gpPreview"><i data-lucide="play"></i> معاينة</button><div id="gpPrevBox" hidden></div></div>' +
          '<div id="gpImport" hidden><input type="file" id="gpFiles" multiple accept=".html,.htm,.css,.js,.json,.txt" /><p class="adm-note" id="gpImpInfo">اختر ملفاً واحداً أو أكثر (HTML / CSS / JS).</p></div>' +
        '</div></section>' +
        '<section class="adm-box"><h4><i data-lucide="users"></i> المستلمون (<span id="gpCount">0</span>)</h4><div class="adm-form">' +
          '<div class="adm-search"><i data-lucide="search"></i><input id="gpSearch" type="search" placeholder="ابحث لإضافة مستخدمين..." /></div>' +
          '<div class="adm-picker" id="gpResults"><p class="adm-muted">اكتب للبحث</p></div>' +
          '<div class="adm-inline"><button class="adm-btn ghost sm" id="gpAddAll">إضافة كل النتائج الظاهرة</button><button class="adm-btn ghost sm" id="gpClear">مسح الاختيار</button></div>' +
          '<div class="adm-chips" id="gpChosen"></div>' +
          '<label class="adm-check"><input type="checkbox" id="gpNotify" checked /> إرسال إشعار للمستلمين</label>' +
        '</div></section></div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn primary" id="gpSave"><i data-lucide="send"></i> إنشاء وتوزيع</button>' });

    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    var tabs = A.$('#gpTabs', m.el), code = A.$('#gpCode', m.el), results = [];
    function paintTabs() {
      tabs.innerHTML = Object.keys(files).map(function(n) { return '<button class="adm-file-tab' + (n === current ? ' active' : '') + '" data-f="' + n + '" dir="ltr">' + n + '</button>'; }).join('');
      A.$$('[data-f]', tabs).forEach(function(b) { b.addEventListener('click', function() { files[current] = code.value; current = b.getAttribute('data-f'); code.value = files[current]; paintTabs(); }); });
      code.value = files[current];
    }
    paintTabs();
    code.addEventListener('input', function() { files[current] = code.value; });

    A.$$('.adm-seg-btn', m.el).forEach(function(b) {
      b.addEventListener('click', function() {
        A.$$('.adm-seg-btn', m.el).forEach(function(x) { x.classList.toggle('active', x === b); });
        var imp = b.getAttribute('data-src') === 'import';
        A.$('#gpWrite', m.el).hidden = imp; A.$('#gpImport', m.el).hidden = !imp;
      });
    });
    A.$('#gpFiles', m.el).addEventListener('change', async function() {
      var list = Array.prototype.slice.call(this.files || []);
      if (!list.length) return;
      var imported = {}, n = 0;
      for (var i = 0; i < list.length; i++) {
        var f = list[i]; var nm = f.name.toLowerCase();
        if (f.size > 2 * 1024 * 1024) { A.toast('error', f.name + ' كبير (الحد 2MB)'); continue; }
        var text = await f.text();
        var key = /\.html?$/.test(nm) ? (imported['index.html'] === undefined ? 'index.html' : f.name) : (nm === 'style.css' || nm === 'script.js' ? nm : (/\.css$/.test(nm) && imported['style.css'] === undefined ? 'style.css' : (/\.js$/.test(nm) && imported['script.js'] === undefined ? 'script.js' : f.name)));
        imported[key] = text; n++;
      }
      if (n) { files = imported; current = Object.keys(files)[0]; paintTabs(); A.$('#gpImpInfo', m.el).textContent = 'تم استيراد ' + n + ' ملف: ' + Object.keys(files).join('، ') + ' (يمكنك تعديلها من تبويب "كتابة")'; }
    });
    A.$('#gpPreview', m.el).addEventListener('click', function() {
      files[current] = code.value;
      var box = A.$('#gpPrevBox', m.el);
      if (!box.hidden) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false; box.innerHTML = ''; box.appendChild(previewFrame(files));
    });

    function paintChosen() {
      var ids = Object.keys(chosen);
      A.$('#gpCount', m.el).textContent = ids.length;
      A.$('#gpChosen', m.el).innerHTML = ids.map(function(id) { return '<span class="adm-chip blue">' + A.esc(chosen[id]) + ' <button data-rm="' + id + '" aria-label="إزالة">×</button></span>'; }).join('');
      A.$$('[data-rm]', m.el).forEach(function(b) { b.addEventListener('click', function() { delete chosen[b.getAttribute('data-rm')]; paintChosen(); paintResults(); }); });
    }
    function paintResults() {
      var box = A.$('#gpResults', m.el);
      if (!results.length) { box.innerHTML = '<p class="adm-muted">لا نتائج</p>'; return; }
      box.innerHTML = results.map(function(u) {
        return '<label class="adm-pick"><input type="checkbox" data-u="' + u.id + '" data-n="' + A.esc(u.username) + '"' + (chosen[u.id] ? ' checked' : '') + ' />' + A.avatar(u.username, null, 'sm') + '<span><b>' + A.esc(u.username) + '</b><small dir="ltr">' + A.esc(u.email) + '</small></span></label>';
      }).join('');
      A.$$('[data-u]', box).forEach(function(c) { c.addEventListener('change', function() { var id = c.getAttribute('data-u'); if (c.checked) chosen[id] = c.getAttribute('data-n'); else delete chosen[id]; paintChosen(); }); });
    }
    A.$('#gpSearch', m.el).addEventListener('input', A.debounce(async function() {
      var q = this.value.trim();
      if (!q) { results = []; paintResults(); return; }
      try { var r = await A.a2('users?limit=30&search=' + encodeURIComponent(q)); results = r.users; paintResults(); } catch (e) { A.toast('error', e.message); }
    }, 300));
    A.$('#gpAddAll', m.el).addEventListener('click', function() { results.forEach(function(u) { chosen[u.id] = u.username; }); paintChosen(); paintResults(); });
    A.$('#gpClear', m.el).addEventListener('click', function() { chosen = {}; paintChosen(); paintResults(); });

    A.$('#gpSave', m.el).addEventListener('click', function() {
      var btn = this;
      files[current] = code.value;
      var ids = Object.keys(chosen).map(Number);
      A.busy(btn, async function() {
        try {
          var r = await A.a2('projects/group-create', { method: 'POST', body: { project_name: A.$('#gpName', m.el).value, project_description: A.$('#gpDesc', m.el).value, files: files, user_ids: ids, notify: A.$('#gpNotify', m.el).checked } });
          A.toast(r.failed && r.failed.length ? 'warning' : 'success', r.message, 6000);
          m.close(); if (A.current === 'projects') load();
        } catch (e) { A.toast('error', e.message); }
      });
    });
  }
})();