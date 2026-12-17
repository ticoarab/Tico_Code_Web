/**
 * admin-users.js — صفحة المستخدمين + نافذة التفاصيل + كل الإجراءات
 */
(function(){
  'use strict';
  var A = window.Admin;

  var S = { search: '', filter: 'all', plan: '', sort: 'newest', page: 1, limit: 25, selected: {} };
  var lastRows = [];

  var REASONS = {
    starting_grant: 'نقاط البداية', weekly_grant: 'نقاط الأسبوع', spend_apk: 'بناء APK', spend_exe: 'بناء EXE',
    business_apk: 'بناء APK (Business)', business_exe: 'بناء EXE (Business)', refund_spend: 'إرجاع نقاط',
    pro_upgrade_bonus: 'مكافأة الترقية', plan_downgrade: 'انتهاء مزايا Pro', admin_grant: 'منحة إدارية', admin_deduct: 'خصم إداري'
  };

  function genPassword() {
    var chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    var arr = new Uint32Array(12);
    crypto.getRandomValues(arr);
    for (var i = 0; i < 10; i++) out += chars[arr[i] % chars.length];
    return out + (arr[10] % 90 + 10);
  }

  /* ============================================================
     صفحة القائمة
     ============================================================ */
  A.pages.users = {
    render: function(main) {
      var qs = new URLSearchParams(window.location.search);
      var uid = parseInt(qs.get('u') || '', 10);

      main.innerHTML =
        '<div class="adm-page-head"><div><h1>المستخدمون</h1><p id="usSub">إدارة كاملة لحسابات المنصة</p></div>' +
          '<div class="adm-head-actions"><button class="adm-btn ghost" id="usBulkDel" hidden><i data-lucide="trash-2"></i> حذف المحدد (<span id="usSelN">0</span>)</button>' +
          '<button class="adm-btn primary" id="usNew"><i data-lucide="user-plus"></i> مستخدم جديد</button></div></div>' +
        '<div class="adm-toolbar">' +
          '<div class="adm-search"><i data-lucide="search"></i><input id="usSearch" type="search" placeholder="ابحث بالاسم أو البريد أو المعرف..." value="' + A.esc(S.search) + '" /></div>' +
          '<select id="usFilter" class="adm-select"><option value="all">كل المستخدمين</option><option value="online">متصلون الآن</option><option value="admins">المشرفون</option><option value="banned">المحظورون</option><option value="new">جدد (7 أيام)</option><option value="inactive">غير نشطين (30 يوماً)</option></select>' +
          '<select id="usPlan" class="adm-select"><option value="">كل الخطط</option><option value="free">مجانية</option><option value="pro">Pro</option><option value="business">Business</option></select>' +
          '<select id="usSort" class="adm-select"><option value="newest">الأحدث تسجيلاً</option><option value="oldest">الأقدم تسجيلاً</option><option value="name">الاسم</option><option value="activity">آخر نشاط</option><option value="projects">عدد المشاريع</option><option value="points">النقاط</option></select>' +
        '</div>' +
        '<div id="usList"></div>';
      A.$('#usFilter').value = S.filter; A.$('#usPlan').value = S.plan; A.$('#usSort').value = S.sort;
      A.icons();

      A.$('#usNew').addEventListener('click', openCreate);
      A.$('#usSearch').addEventListener('input', A.debounce(function() { S.search = this.value.trim(); S.page = 1; load(); }, 300));
      ['usFilter:filter', 'usPlan:plan', 'usSort:sort'].forEach(function(x) {
        var p = x.split(':');
        A.$('#' + p[0]).addEventListener('change', function() { S[p[1]] = this.value; S.page = 1; load(); });
      });
      A.$('#usBulkDel').addEventListener('click', bulkDelete);

      load();
      A.timers.push(setInterval(function() { if (A.current === 'users' && !document.hidden && !document.querySelector('.adm-modal-ov')) load(true); }, 30000));
      if (uid > 0) { history.replaceState({}, '', '/admin/users'); A.pages.users.openDetail(uid); }
    },

    openDetail: openDetail
  };

  async function load(silent) {
    var box = A.$('#usList');
    if (!box) return;
    if (!silent) box.innerHTML = '<div class="adm-loading"><div class="spinner"></div></div>';
    var q = 'users?page=' + S.page + '&limit=' + S.limit + '&filter=' + S.filter + '&sort=' + S.sort +
      (S.plan ? '&plan=' + S.plan : '') + (S.search ? '&search=' + encodeURIComponent(S.search) : '');
    try {
      var d = await A.a2(q);
      lastRows = d.users;
      A.$('#usSub').textContent = A.num(d.total) + ' مستخدم — ' + A.num(d.online_total) + ' متصل الآن';
      var pill = A.$('#admOnlineCount'); if (pill) pill.textContent = A.num(d.online_total);
      paintTable(d);
    } catch (e) {
      if (!silent) {
        box.innerHTML = A.errorBox(e.message, 'usRetry');
        A.icons();
        var r = A.$('#usRetry'); if (r) r.addEventListener('click', function() { load(); });
      }
    }
  }

  function actBtn(act, id, icon, title, cls) {
    return '<button class="adm-act ' + (cls || '') + '" data-act="' + act + '" data-id="' + id + '" title="' + title + '" aria-label="' + title + '"><i data-lucide="' + icon + '"></i></button>';
  }

  function paintTable(d) {
    var box = A.$('#usList');
    if (!d.users.length) { box.innerHTML = A.empty('users', 'لا يوجد مستخدمون', 'جرّب تغيير البحث أو الفلتر.'); A.icons(); return; }
    var h = '<div class="adm-table-wrap"><table class="adm-table users"><thead><tr>' +
      '<th class="chk"><input type="checkbox" id="usAll" aria-label="تحديد الكل" /></th><th>المستخدم</th><th>المعرف</th><th>الدور</th><th>الخطة</th><th>النقاط</th><th>المشاريع</th><th>آخر نشاط</th><th>الحالة</th><th>الخصائص</th></tr></thead><tbody>';
    d.users.forEach(function(u) {
      h += '<tr data-row="' + u.id + '">' +
        '<td class="chk" data-label=""><input type="checkbox" class="us-chk" data-id="' + u.id + '"' + (S.selected[u.id] ? ' checked' : '') + (u.is_admin ? ' disabled' : '') + ' aria-label="تحديد" /></td>' +
        '<td data-label="المستخدم"><div class="adm-usercell">' + A.avatar(u.username, u.online) + '<div><b>' + A.esc(u.username) + '</b><small dir="ltr">' + A.esc(u.email) + '</small></div></div></td>' +
        '<td data-label="المعرف"><code>#' + u.id + '</code></td>' +
        '<td data-label="الدور">' + (u.is_admin ? '<span class="adm-chip purple"><i data-lucide="shield"></i> مشرف</span>' : '<span class="adm-chip">مستخدم</span>') + '</td>' +
        '<td data-label="الخطة">' + A.planChip(u.plan, u.plan === 'free' ? null : u.billing) + '</td>' +
        '<td data-label="النقاط">' + A.pointsCell(u) + '</td>' +
        '<td data-label="المشاريع"><b>' + A.num(u.projects_count) + '</b></td>' +
        '<td data-label="آخر نشاط">' + (u.online ? '<span class="adm-live">' + (u.presence_page === 'editor' ? 'في المحرر' : 'في لوحة التحكم') + '</span>' : '<span class="adm-muted">' + A.ago(u.last_activity_at || u.last_login_at) + '</span>') + '</td>' +
        '<td data-label="الحالة">' + (u.banned ? '<span class="adm-chip red">محظور</span>' : (u.online ? '<span class="adm-chip green">نشط</span>' : '<span class="adm-chip">غير نشط</span>')) + '</td>' +
        '<td data-label="الخصائص"><div class="adm-acts">' +
          actBtn('view', u.id, 'eye', 'عرض التفاصيل') + actBtn('message', u.id, 'send', 'رسالة جديدة') +
          actBtn('manage', u.id, 'sliders-horizontal', 'الخطة والنقاط', 'accent') +
          actBtn(u.banned ? 'unban' : 'ban', u.id, u.banned ? 'shield-check' : 'ban', u.banned ? 'رفع الحظر' : 'حظر', u.banned ? 'ok' : 'warn') +
          actBtn(u.is_admin ? 'demote' : 'promote', u.id, u.is_admin ? 'user-minus' : 'user-cog', u.is_admin ? 'إزالة المشرف' : 'ترقية إلى مشرف') +
          actBtn('delete', u.id, 'trash-2', 'حذف', 'danger') +
        '</div></td></tr>';
    });
    h += '</tbody></table></div>' + A.pagination(d.page, d.pages, d.total);
    box.innerHTML = h;
    A.icons();

    A.$$('.adm-act', box).forEach(function(b) {
      b.addEventListener('click', function() { rowAction(b.getAttribute('data-act'), parseInt(b.getAttribute('data-id'), 10)); });
    });
    A.$$('[data-row]', box).forEach(function(tr) {
      tr.addEventListener('dblclick', function() { openDetail(parseInt(tr.getAttribute('data-row'), 10)); });
    });
    A.$$('.us-chk', box).forEach(function(c) {
      c.addEventListener('change', function() { var id = parseInt(c.getAttribute('data-id'), 10); if (c.checked) S.selected[id] = true; else delete S.selected[id]; syncBulk(); });
    });
    var all = A.$('#usAll', box);
    if (all) all.addEventListener('change', function() {
      A.$$('.us-chk:not(:disabled)', box).forEach(function(c) { c.checked = all.checked; var id = parseInt(c.getAttribute('data-id'), 10); if (all.checked) S.selected[id] = true; else delete S.selected[id]; });
      syncBulk();
    });
    A.$$('[data-pg]', box).forEach(function(b) { b.addEventListener('click', function() { S.page = parseInt(b.getAttribute('data-pg'), 10); load(); }); });
    syncBulk();
  }

  function syncBulk() {
    var n = Object.keys(S.selected).length;
    var b = A.$('#usBulkDel'); if (!b) return;
    b.hidden = n === 0;
    A.$('#usSelN').textContent = n;
  }

  function findRow(id) { return lastRows.filter(function(u) { return u.id === id; })[0]; }

  function rowAction(act, id) {
    var u = findRow(id);
    if (act === 'view') return openDetail(id);
    if (act === 'message') return openMessage([id], u ? u.username : '#' + id);
    if (act === 'manage') return openManage(id);
    if (act === 'ban') return openBan(id, u ? u.username : '#' + id);
    if (act === 'unban') return doUnban(id, u ? u.username : '');
    if (act === 'promote' || act === 'demote') return doRole(id, act === 'promote', u ? u.username : '');
    if (act === 'delete') return confirmDelete([id], u ? u.username : '#' + id);
  }

  /* ============================================================
     إجراءات سريعة
     ============================================================ */
  function afterChange() { load(true); }

  async function doUnban(id, name) {
    var ok = await A.confirm({ title: 'رفع الحظر', message: 'رفع الحظر عن <b>' + A.esc(name) + '</b>؟', confirmText: 'رفع الحظر',
      onConfirm: async function() { await A.api('admin/ban', { method: 'POST', body: { action: 'unban', user_id: id } }); } });
    if (ok) { A.toast('success', 'تم رفع الحظر'); afterChange(); refreshDetailIfOpen(id); }
  }

  async function doRole(id, makeAdmin, name) {
    var ok = await A.confirm({
      title: makeAdmin ? 'ترقية إلى مشرف' : 'إزالة صلاحيات المشرف',
      message: makeAdmin ? 'سيحصل <b>' + A.esc(name) + '</b> على صلاحيات إدارة كاملة. تأكد أنك تثق به.' : 'ستُزال صلاحيات المشرف عن <b>' + A.esc(name) + '</b>.',
      confirmText: makeAdmin ? 'ترقية' : 'إزالة', danger: makeAdmin,
      onConfirm: async function() { await A.a2('users/' + id + '/role', { method: 'POST', body: { admin: makeAdmin } }); }
    });
    if (ok) { A.toast('success', makeAdmin ? 'تمت الترقية' : 'أُزيلت الصلاحيات'); afterChange(); refreshDetailIfOpen(id); }
  }

  function confirmDelete(ids, label) {
    return A.confirm({
      title: 'حذف نهائي', danger: true, confirmText: 'احذف نهائياً',
      message: 'سيُحذف <b>' + A.esc(label) + '</b> مع كل مشاريعه وملفاته وبياناته. <b>لا يمكن التراجع.</b>',
      onConfirm: async function() {
        var r = await A.a2('users/bulk-delete', { method: 'POST', body: { user_ids: ids } });
        A.toast(r.deleted ? 'success' : 'warning', r.message, 5000);
        ids.forEach(function(i) { delete S.selected[i]; });
        afterChange();
        A.$$('.adm-modal-ov').forEach(function(o) { o.parentNode && o.parentNode.removeChild(o); });
        document.body.classList.remove('adm-modal-open');
      }
    });
  }

  function bulkDelete() {
    var ids = Object.keys(S.selected).map(Number);
    if (ids.length) confirmDelete(ids, ids.length + ' مستخدم');
  }

  /* ============================================================
     مستخدم جديد
     ============================================================ */
  function openCreate() {
    var m = A.modal({
      title: 'مستخدم جديد', icon: 'user-plus', size: 'md',
      body:
        '<p class="adm-note">يُنشأ الحساب مباشرة بدون أي تحقق بريد. لا يجوز أن يكون الاسم أو البريد مستخدماً.</p>' +
        '<div class="adm-form">' +
          '<label>اسم المستخدم<input id="ncName" maxlength="30" autocomplete="off" /></label>' +
          '<label>البريد الإلكتروني<input id="ncEmail" type="email" dir="ltr" autocomplete="off" /></label>' +
          '<label>كلمة المرور<div class="adm-inline"><input id="ncPass" dir="ltr" autocomplete="off" /><button type="button" class="adm-btn ghost sm" id="ncGen"><i data-lucide="wand-2"></i> توليد</button></div></label>' +
          '<div class="adm-form-row"><label>الدور<select id="ncRole"><option value="user">مستخدم عادي</option><option value="admin">مشرف</option></select></label>' +
          '<label>الخطة<select id="ncPlan"><option value="free">مجانية</option><option value="pro">Pro</option><option value="business">Business</option></select></label></div>' +
          '<div id="ncConf"></div>' +
        '</div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn primary" id="ncSave"><i data-lucide="check"></i> إنشاء المستخدم</button>'
    });
    A.$('#ncGen', m.el).addEventListener('click', function() { A.$('#ncPass', m.el).value = genPassword(); });
    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    A.$('#ncSave', m.el).addEventListener('click', function() {
      var btn = this;
      A.busy(btn, async function() {
        var conf = A.$('#ncConf', m.el); conf.innerHTML = '';
        try {
          var r = await A.a2('users', { method: 'POST', body: {
            username: A.$('#ncName', m.el).value.trim(), email: A.$('#ncEmail', m.el).value.trim(),
            password: A.$('#ncPass', m.el).value, role: A.$('#ncRole', m.el).value, plan: A.$('#ncPlan', m.el).value } });
          A.toast('success', r.message);
          m.close(); S.page = 1; load();
        } catch (e) {
          if (e.data && e.data.code === 'conflict') {
            var lbl = { username: 'اسم المستخدم', email: 'البريد الإلكتروني', username_projects: 'اسم المستخدم (مرتبط بمشاريع موجودة)' };
            conf.innerHTML = '<div class="adm-conflict"><b><i data-lucide="alert-triangle"></i> يوجد تعارض</b>' + e.data.conflicts.map(function(c) {
              return '<div class="adm-conflict-row"><span>' + lbl[c.field] + ' مستخدم من قبل <b>' + A.esc(c.user.username) + '</b>' + (c.user.email ? ' <small dir="ltr">(' + A.esc(c.user.email) + ')</small>' : '') + (c.user.id ? ' — المعرف #' + c.user.id : '') + '</span>' +
                (c.user.id ? '<button class="adm-btn ghost sm" data-detail="' + c.user.id + '">تفاصيل</button>' : '') + '</div>';
            }).join('') + '</div>';
            A.icons();
            A.$$('[data-detail]', conf).forEach(function(b) { b.addEventListener('click', function() { openDetail(parseInt(b.getAttribute('data-detail'), 10)); }); });
          } else A.toast('error', e.message);
        }
      });
    });
  }

  /* ============================================================
     رسالة (إشعار عادي / منبثق)
     ============================================================ */
  function openMessage(ids, label) {
    var m = A.modal({
      title: 'رسالة جديدة إلى ' + label, icon: 'send', size: 'md',
      body:
        '<div class="adm-form">' +
          '<label>نوع الرسالة<select id="mgType"><option value="notification">إشعار عادي (يظهر في قائمة الإشعارات)</option><option value="popup">نافذة منبثقة (تظهر عند دخوله)</option></select></label>' +
          '<label>العنوان<input id="mgTitle" maxlength="200" /></label>' +
          '<label>النص<textarea id="mgBody" rows="4" maxlength="5000"></textarea></label>' +
          '<div class="adm-form-row"><label>الأيقونة<select id="mgIcon"><option value="bell">جرس</option><option value="info">معلومة</option><option value="megaphone">إعلان</option><option value="gift">هدية</option><option value="shield-check">أمان</option><option value="alert-triangle">تنبيه</option></select></label>' +
          '<label>نص الزر (اختياري)<input id="mgActLabel" maxlength="100" /></label></div>' +
          '<label>رابط الزر (اختياري)<input id="mgActUrl" dir="ltr" placeholder="/dashboard/subscription أو https://..." /></label>' +
        '</div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn primary" id="mgSend"><i data-lucide="send"></i> إرسال</button>'
    });
    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    A.$('#mgSend', m.el).addEventListener('click', function() {
      var btn = this;
      A.busy(btn, async function() {
        try {
          var r = await A.a2('notify', { method: 'POST', body: {
            target: 'users', user_ids: ids, delivery_type: A.$('#mgType', m.el).value, title: A.$('#mgTitle', m.el).value,
            body: A.$('#mgBody', m.el).value, icon: A.$('#mgIcon', m.el).value,
            action_label: A.$('#mgActLabel', m.el).value, action_url: A.$('#mgActUrl', m.el).value } });
          A.toast('success', r.message); m.close();
        } catch (e) { A.toast('error', e.message); }
      });
    });
  }

  /* ============================================================
     حظر
     ============================================================ */
  function openBan(id, name) {
    var m = A.modal({
      title: 'حظر ' + name, icon: 'ban', size: 'md',
      body:
        '<div class="adm-form">' +
          '<label>سبب الحظر (يراه المستخدم)<input id="bnReason" maxlength="500" /></label>' +
          '<label>رسالة إضافية (اختياري)<textarea id="bnMsg" rows="3" maxlength="2000"></textarea></label>' +
          '<div class="adm-form-row"><label>المدة<select id="bnDur"><option value="0">دائم</option><option value="1">ساعة</option><option value="24">يوم</option><option value="72">3 أيام</option><option value="168">أسبوع</option><option value="720">30 يوماً</option></select></label>' +
          '<label>لون النافذة<select id="bnColor"><option value="danger">أحمر</option><option value="warning">برتقالي</option><option value="primary">أزرق</option><option value="purple">بنفسجي</option></select></label></div>' +
          '<fieldset class="adm-perms"><legend>ما الذي يستطيع فعله أثناء الحظر؟</legend>' +
          '<label class="adm-check"><input type="checkbox" id="bnLogout" checked /> تسجيل الخروج</label>' +
          '<label class="adm-check"><input type="checkbox" id="bnExport" checked /> تصدير بياناته</label>' +
          '<label class="adm-check"><input type="checkbox" id="bnContact" checked /> التواصل معنا</label>' +
          '<label class="adm-check"><input type="checkbox" id="bnDelete" /> حذف حسابه</label></fieldset>' +
        '</div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn danger" id="bnSave"><i data-lucide="ban"></i> حظر</button>'
    });
    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    A.$('#bnSave', m.el).addEventListener('click', function() {
      var btn = this;
      A.busy(btn, async function() {
        try {
          await A.api('admin/ban', { method: 'POST', body: {
            action: 'ban', user_id: id, reason: A.$('#bnReason', m.el).value.trim(), message: A.$('#bnMsg', m.el).value.trim(),
            popup_color: A.$('#bnColor', m.el).value, duration_hours: parseFloat(A.$('#bnDur', m.el).value),
            allow_logout: A.$('#bnLogout', m.el).checked, allow_export: A.$('#bnExport', m.el).checked,
            allow_contact: A.$('#bnContact', m.el).checked, allow_delete_account: A.$('#bnDelete', m.el).checked } });
          A.toast('success', 'تم حظر ' + name); m.close(); afterChange(); refreshDetailIfOpen(id);
        } catch (e) { A.toast('error', e.message); }
      });
    });
  }

  /* ============================================================
     الخطة والنقاط
     ============================================================ */
  async function openManage(id) {
    var d;
    try { d = await A.a2('users/' + id); } catch (e) { return A.toast('error', e.message); }
    var u = d.user, p = d.points;
    var billing = d.subscription && d.subscription.billing ? d.subscription.billing : 'monthly';
    var m = A.modal({
      title: 'الخطة والنقاط — ' + u.username, icon: 'sliders-horizontal', size: 'lg',
      body:
        '<div class="adm-split">' +
        '<section class="adm-box"><h4><i data-lucide="crown"></i> الخطة</h4>' +
          '<p class="adm-note">الحالية: ' + A.planChip(d.plan, d.plan === 'free' ? null : billing) + '</p>' +
          '<div class="adm-form"><label>الخطة<select id="mpPlan"><option value="free">مجانية</option><option value="pro">Pro</option><option value="business">Business</option></select></label>' +
          '<label id="mpBillWrap">نوع الفوترة<select id="mpBill"><option value="monthly">شهري</option><option value="yearly">سنوي</option></select></label>' +
          '<p class="adm-note warn">تغيير الخطة يدوياً لا يمر عبر Stripe. عند الرجوع إلى المجانية يُلغى اشتراك Stripe تلقائياً إن وُجد.</p>' +
          '<button class="adm-btn primary" id="mpPlanSave"><i data-lucide="check"></i> تطبيق الخطة</button></div></section>' +
        '<section class="adm-box"><h4><i data-lucide="gem"></i> نقاط البناء</h4>' +
          '<p class="adm-note">الرصيد: <b dir="ltr">' + A.num(p.gold) + ' / ' + (p.max == null ? '∞' : A.num(p.max)) + '</b>' + (p.override != null ? ' (حد مخصص ' + p.override + ')' : '') + '</p>' +
          '<div class="adm-form"><div class="adm-form-row"><label>الإجراء<select id="mpAct"><option value="add">زيادة</option><option value="subtract">إنقاص</option><option value="set">تعيين الرصيد</option></select></label>' +
          '<label>الكمية<input id="mpAmt" type="number" min="0" value="5" dir="ltr" /></label></div>' +
          '<label class="adm-check"><input type="checkbox" id="mpIgnore" /> تجاوز الحد الأقصى</label>' +
          '<label>ملاحظة (تظهر في السجل)<input id="mpNote" maxlength="150" /></label>' +
          '<button class="adm-btn primary" id="mpPtsSave"><i data-lucide="check"></i> تنفيذ</button>' +
          '<hr /><label>الحد الأقصى المخصص للنقاط<div class="adm-inline"><input id="mpLimit" type="number" min="0" max="10000" dir="ltr" placeholder="الافتراضي للخطة: ' + p.plan_default_max + '" value="' + (p.override != null ? p.override : '') + '" />' +
          '<button class="adm-btn ghost sm" id="mpLimitSave">حفظ</button><button class="adm-btn ghost sm" id="mpLimitReset">إعادة</button></div></label></div></section>' +
        '</div>',
      footer: '<button class="adm-btn ghost" data-close>إغلاق</button>'
    });
    A.$('#mpPlan', m.el).value = d.plan; A.$('#mpBill', m.el).value = billing;
    function billVis() { A.$('#mpBillWrap', m.el).style.display = A.$('#mpPlan', m.el).value === 'free' ? 'none' : ''; }
    A.$('#mpPlan', m.el).addEventListener('change', billVis); billVis();
    A.$('[data-close]', m.foot).addEventListener('click', m.close);

    function done(msg) { A.toast('success', msg); afterChange(); m.close(); refreshDetailIfOpen(id); }
    A.$('#mpPlanSave', m.el).addEventListener('click', function() {
      A.busy(this, async function() {
        try { var r = await A.a2('users/' + id + '/plan', { method: 'POST', body: { plan: A.$('#mpPlan', m.el).value, billing: A.$('#mpBill', m.el).value } }); done(r.message); }
        catch (e) { A.toast('error', e.message); }
      });
    });
    A.$('#mpPtsSave', m.el).addEventListener('click', function() {
      A.busy(this, async function() {
        try {
          var r = await A.a2('users/' + id + '/points', { method: 'POST', body: { action: A.$('#mpAct', m.el).value, amount: parseInt(A.$('#mpAmt', m.el).value, 10), ignore_cap: A.$('#mpIgnore', m.el).checked, reason: A.$('#mpNote', m.el).value } });
          done(r.message);
        } catch (e) { A.toast('error', e.message); }
      });
    });
    function setLimit(val) {
      return async function() {
        try { var r = await A.a2('users/' + id + '/points-limit', { method: 'POST', body: { max: val === undefined ? A.$('#mpLimit', m.el).value : null } }); done(r.message); }
        catch (e) { A.toast('error', e.message); }
      };
    }
    A.$('#mpLimitSave', m.el).addEventListener('click', setLimit());
    A.$('#mpLimitReset', m.el).addEventListener('click', setLimit(null));
  }

  /* ============================================================
     إعادة تعيين كلمة المرور + إبطال الجلسات
     ============================================================ */
  function openReset(id, name) {
    var m = A.modal({
      title: 'كلمة مرور جديدة — ' + name, icon: 'key-round', size: 'sm',
      body: '<div class="adm-form"><label>كلمة المرور الجديدة<div class="adm-inline"><input id="rpPass" dir="ltr" autocomplete="off" /><button class="adm-btn ghost sm" id="rpGen"><i data-lucide="wand-2"></i> توليد</button></div></label>' +
            '<p class="adm-note warn">ستُبطل كل جلساته الحالية بعد التغيير. انسخ الكلمة وأرسلها له بطريقة آمنة.</p></div>',
      footer: '<button class="adm-btn ghost" data-close>إلغاء</button><button class="adm-btn primary" id="rpSave">تعيين</button>'
    });
    A.$('#rpGen', m.el).addEventListener('click', function() { A.$('#rpPass', m.el).value = genPassword(); });
    A.$('[data-close]', m.foot).addEventListener('click', m.close);
    A.$('#rpSave', m.el).addEventListener('click', function() {
      A.busy(this, async function() {
        try {
          var pw = A.$('#rpPass', m.el).value;
          await A.api('admin/user-action', { method: 'POST', body: { id: id, act: 'reset_password', password: pw } });
          await A.api('admin/user-action', { method: 'POST', body: { id: id, act: 'revoke_sessions' } });
          try { await navigator.clipboard.writeText(pw); A.toast('success', 'تم التعيين ونُسخت الكلمة'); } catch (e) { A.toast('success', 'تم التعيين'); }
          m.close();
        } catch (e) { A.toast('error', e.message); }
      });
    });
  }

  async function doRevoke(id, name) {
    var ok = await A.confirm({ title: 'إبطال الجلسات', message: 'سيُخرَج <b>' + A.esc(name) + '</b> من كل أجهزته.', confirmText: 'إبطال',
      onConfirm: async function() { await A.api('admin/user-action', { method: 'POST', body: { id: id, act: 'revoke_sessions' } }); } });
    if (ok) A.toast('success', 'أُبطلت كل الجلسات');
  }

  /* ============================================================
     نافذة التفاصيل
     ============================================================ */
  var openDetailId = null, detailModal = null;

  function refreshDetailIfOpen(id) { if (openDetailId === id && detailModal) { detailModal.close(); openDetail(id); } }

  function card(icon, title, inner, wide) {
    return '<section class="adm-card sm' + (wide ? ' wide' : '') + '"><div class="adm-card-head"><h3><i data-lucide="' + icon + '"></i> ' + title + '</h3></div>' + inner + '</section>';
  }
  function kv(rows) {
    return '<dl class="adm-kv">' + rows.map(function(r) { return '<div><dt>' + r[0] + '</dt><dd' + (r[2] ? ' dir="ltr"' : '') + '>' + (r[1] == null || r[1] === '' ? '—' : r[1]) + '</dd></div>'; }).join('') + '</dl>';
  }

  async function openDetail(id) {
    var d;
    try { d = await A.a2('users/' + id); } catch (e) { return A.toast('error', e.message); }
    var u = d.user, p = d.points, sub = d.subscription || {};
    var activeBan = (d.bans || []).filter(function(b) { return b.is_active && (!b.banned_until || b.banned_until * 1000 > Date.now()); })[0];
    var body = '';

    body += '<div class="adm-ud-head">' + A.avatar(u.username, d.online, 'xl') +
      '<div class="adm-ud-title"><h2>' + A.esc(u.username) + '</h2><span dir="ltr">' + A.esc(u.email) + '</span>' +
      '<div class="adm-chips">' +
        (u.is_admin ? '<span class="adm-chip purple"><i data-lucide="shield"></i> مشرف</span>' : '<span class="adm-chip">مستخدم عادي</span>') +
        A.planChip(d.plan, d.plan === 'free' ? null : sub.billing) +
        (d.online ? '<span class="adm-chip green">نشط الآن — ' + (d.presence && d.presence.page === 'editor' ? 'في المحرر' : 'في لوحة التحكم') + '</span>' : '<span class="adm-chip">غير نشط</span>') +
        (activeBan ? '<span class="adm-chip red">محظور</span>' : '') +
      '</div></div></div>';

    body += '<div class="adm-grid cols-4 tight">' +
      '<div class="adm-mini"><b>' + A.num(d.projects.length) + '</b><span>المشاريع</span></div>' +
      '<div class="adm-mini"><b>' + A.num(u.login_count || 0) + '</b><span>مرات الدخول</span></div>' +
      '<div class="adm-mini"><b>' + A.num(d.total_builds) + '</b><span>بناءات ناجحة</span></div>' +
      '<div class="adm-mini"><b dir="ltr">' + (d.plan === 'business' ? '∞' : A.num(p.gold) + ' / ' + A.num(p.max)) + '</b><span>النقاط</span></div></div>';

    body += '<div class="adm-ud-actions">' +
      '<button class="adm-btn ghost" data-x="reset"><i data-lucide="key-round"></i> كلمة مرور جديدة</button>' +
      '<button class="adm-btn ghost" data-x="revoke"><i data-lucide="log-out"></i> إبطال الجلسات</button>' +
      '<button class="adm-btn ghost" data-x="message"><i data-lucide="send"></i> رسالة</button>' +
      '<button class="adm-btn accent" data-x="manage"><i data-lucide="sliders-horizontal"></i> الخطة والنقاط</button>' +
      (activeBan ? '<button class="adm-btn ghost" data-x="unban"><i data-lucide="shield-check"></i> رفع الحظر</button>' : '<button class="adm-btn warn" data-x="ban"><i data-lucide="ban"></i> حظر</button>') +
      '<button class="adm-btn ghost" data-x="role"><i data-lucide="user-cog"></i> ' + (u.is_admin ? 'إزالة المشرف' : 'ترقية إلى مشرف') + '</button>' +
      '<button class="adm-btn danger" data-x="delete"><i data-lucide="trash-2"></i> حذف الحساب</button></div>';

    body += '<div class="adm-grid cols-2">';
    body += card('user', 'بيانات المستخدم', kv([
      ['المعرف', '#' + u.id], ['تاريخ التسجيل', A.dateTime(u.created_at)], ['آخر دخول', A.dateTime(u.last_login_at)],
      ['آخر نشاط', A.ago(u.last_activity_at)], ['البريد مؤكد', u.email_verified ? 'نعم' : 'لا'], ['طريقة التسجيل', u.oauth_provider || 'بريد وكلمة مرور']]));
    body += card('wifi', 'الشبكة والجهاز', kv([
      ['آخر IP', A.esc(u.last_login_ip || u.last_ip), true], ['الدولة', A.esc(u.last_country)], ['الجهاز', A.esc(u.last_device)],
      ['المتصفح', A.esc(u.last_browser)], ['النظام', A.esc(u.last_os)], ['User-Agent', '<small>' + A.esc(String(u.last_user_agent || '').substring(0, 120)) + '</small>', true]]));
    body += card('credit-card', 'الاشتراك والخطة', kv([
      ['الخطة الفعلية', A.planLabel(d.plan)], ['حالة الاشتراك', sub.status || 'بدون'], ['الفوترة', A.billingLabel(sub.billing) || '—'],
      ['بدأ في', A.date(sub.started_at)], ['آخر دفعة', A.date(sub.last_payment_at)], ['التجديد القادم', A.date(sub.next_payment_at)],
      ['Stripe', sub.stripe_subscription_id ? '<small>' + A.esc(sub.stripe_subscription_id) + '</small>' : 'غير مرتبط', true]]));
    body += card('gem', 'نظام النقاط', kv([
      ['الرصيد', d.plan === 'business' ? 'بدون نقاط' : A.num(p.gold) + ' / ' + A.num(p.max)], ['نقاط أسبوعية', d.plan === 'business' ? '—' : '+' + p.weekly],
      ['حد الخطة', p.plan_default_max || '—'], ['حد مخصص', p.override != null ? p.override : 'لا يوجد'], ['آخر منح', A.date(p.last_grant_at)]]) +
      (d.points_log.length ? '<div class="adm-list slim">' + d.points_log.slice(0, 6).map(function(l) {
        return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(REASONS[l.reason] || l.reason) + '</b><small>' + A.ago(l.created_at) + '</small></div><b class="' + (l.delta > 0 ? 'pos' : (l.delta < 0 ? 'neg' : '')) + '" dir="ltr">' + (l.delta > 0 ? '+' : '') + l.delta + '</b></div>';
      }).join('') + '</div>' : ''));
    body += '</div>';

    body += card('folder', 'المشاريع (' + d.projects.length + ')', d.projects.length ? '<div class="adm-list">' + d.projects.map(function(pr) {
      return '<div class="adm-line clickable" data-proj="' + pr.id + '"><div class="adm-line-main"><b>' + A.esc(pr.project_name) + (pr.is_banned ? ' <span class="adm-chip red">محظور</span>' : '') + '</b><small dir="ltr">' + A.esc(pr.project_identifier) + '</small></div>' +
        '<span class="adm-muted">' + A.num(pr.files_count) + ' ملف · ' + A.bytes(pr.size_bytes) + '</span></div>';
    }).join('') + '</div>' : A.empty('folder', 'لا توجد مشاريع'), true);

    body += '<div class="adm-grid cols-2">';
    body += card('hammer', 'سجل البناءات', d.exports_log.length ? '<div class="adm-list slim">' + d.exports_log.slice(0, 10).map(function(b) {
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(b.project_name || '—') + '</b><small>' + A.ago(b.created_at) + '</small></div><span class="adm-chip">' + A.esc(String(b.type).toUpperCase()) + '</span><span class="adm-chip ' + (b.status === 'success' ? 'green' : 'red') + '">' + (b.status === 'success' ? 'نجح' : 'فشل') + '</span></div>';
    }).join('') + '</div>' : A.empty('hammer', 'لا توجد بناءات'));
    body += card('receipt', 'سجل الدفعات', d.payments.length ? '<div class="adm-list slim">' + d.payments.slice(0, 10).map(function(x) {
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.planLabel(x.plan) + ' ' + A.billingLabel(x.billing) + '</b><small>' + A.ago(x.paid_at || x.created_at) + '</small></div><span class="adm-chip ' + (x.status === 'succeeded' ? 'green' : (x.status === 'refunded' ? 'orange' : 'red')) + '">' + x.status + '</span><b dir="ltr">' + A.money(x.amount_cents, x.currency) + '</b></div>';
    }).join('') + '</div>' : A.empty('receipt', 'لا توجد دفعات'));
    body += card('ban', 'سجل الحظر', d.bans.length ? '<div class="adm-list slim">' + d.bans.map(function(b) {
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(b.reason) + '</b><small>' + A.ago(b.created_at) + (b.banned_until ? ' — حتى ' + A.dateTime(new Date(b.banned_until * 1000).toISOString()) : ' — دائم') + '</small></div><span class="adm-chip ' + (b.is_active ? 'red' : '') + '">' + (b.is_active ? 'نشط' : 'مرفوع') + '</span></div>';
    }).join('') + '</div>' : A.empty('shield-check', 'لا يوجد حظر'));
    body += card('activity', 'آخر العمليات', d.activity.length ? '<div class="adm-list slim">' + d.activity.slice(0, 10).map(function(a) {
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(a.action) + '</b><small dir="ltr">' + A.esc(a.ip_address || '') + ' — ' + A.ago(a.created_at) + '</small></div></div>';
    }).join('') + '</div>' : A.empty('activity', 'لا توجد عمليات'));
    body += '</div>';

    openDetailId = id;
    var m = detailModal = A.modal({ title: 'تفاصيل المستخدم', icon: 'user', size: 'xl', body: body, onClose: function() { if (detailModal === m) { detailModal = null; openDetailId = null; } } });

    A.$$('[data-x]', m.el).forEach(function(b) {
      b.addEventListener('click', function() {
        var x = b.getAttribute('data-x');
        if (x === 'reset') openReset(id, u.username);
        else if (x === 'revoke') doRevoke(id, u.username);
        else if (x === 'message') openMessage([id], u.username);
        else if (x === 'manage') openManage(id);
        else if (x === 'ban') openBan(id, u.username);
        else if (x === 'unban') doUnban(id, u.username);
        else if (x === 'role') doRole(id, !u.is_admin, u.username);
        else if (x === 'delete') confirmDelete([id], u.username);
      });
    });
    A.$$('[data-proj]', m.el).forEach(function(r) {
      r.addEventListener('click', function() { if (A.pages.projects && A.pages.projects.openDetail) A.pages.projects.openDetail(parseInt(r.getAttribute('data-proj'), 10)); });
    });
  }

  A.openUserPicker = null; // يُعرَّف في admin-projects.js
})();