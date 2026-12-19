/**
 * admin-sections.js — الأقسام المنقولة من اللوحة القديمة:
 * الرسائل والتقارير، الحظر والأمان، الإشعارات
 */
(function(){
  'use strict';
  var A = window.Admin;
  var E = A.esc;

  function head(title, icon, extra) {
    return '<div class="adm-page-head"><h1><i data-lucide="' + icon + '"></i> ' + title + '</h1>' + (extra || '') + '</div>';
  }
  function fail(main, e, id, page) {
    main.innerHTML = A.errorBox(e.message, id);
    A.icons();
    var r = A.$('#' + id);
    if (r) r.addEventListener('click', function() { A.render(page); });
  }
  function post(path, body) { return A.api('admin/' + path, { method: 'POST', body: body }); }
  function act(btn, fn, page, okMsg) {
    A.busy(btn, async function() {
      try { await fn(); A.toast('success', okMsg); A.render(page); }
      catch (e) { A.toast('error', e.message); }
    });
  }

  /* ========== الرسائل والتقارير ========== */
  A.pages.messages = {
    render: async function(main) {
      try {
        var d = await A.api('admin/reports?limit=100');
        var rows = d.reports || [];
        var html = head('الرسائل والتقارير (' + A.num(d.total) + ')', 'mail');
        if (!rows.length) html += A.empty('mail', 'لا توجد رسائل', 'ستظهر هنا رسائل صفحة اتصل بنا.');
        rows.forEach(function(m) {
          var unread = m.status !== 'read';
          html += '<div class="adm-card sx-item' + (unread ? ' sx-unread' : '') + '">' +
            '<div class="sx-row"><b>' + E(m.subject || 'بدون موضوع') + '</b><small>' + A.dateTime(m.created_at) + '</small></div>' +
            '<div class="sx-meta">' + E(m.full_name || '') + ' · ' + E(m.email || '') + (m.phone ? ' · ' + E(m.phone) : '') +
            (m.source ? ' · <span class="adm-chip">' + E(m.source) + '</span>' : '') + '</div>' +
            '<p class="sx-text">' + E(m.message || '') + '</p>' +
            '<div class="sx-actions">' +
            (unread ? '<button class="adm-btn" data-read="' + m.id + '">تعيين كمقروء</button>' : '') +
            '<button class="adm-btn danger" data-del="' + m.id + '">حذف</button></div></div>';
        });
        main.innerHTML = html;
        A.icons();
        A.$$('[data-read]').forEach(function(b) {
          b.addEventListener('click', function() {
            act(b, function() { return post('report-action', { id: +b.dataset.read, act: 'mark_read' }); }, 'messages', 'تم التعيين كمقروء');
          });
        });
        A.$$('[data-del]').forEach(function(b) {
          b.addEventListener('click', function() {
            A.confirm({ title: 'حذف الرسالة', message: 'سيتم حذف الرسالة نهائياً.', confirmText: 'حذف', danger: true,
              onConfirm: async function() { await post('report-action', { id: +b.dataset.del, act: 'delete' }); A.render('messages'); } });
          });
        });
      } catch (e) { fail(main, e, 'msgRetry', 'messages'); }
    }
  };

  /* ========== الحظر والأمان ========== */
  function remain(s) {
    if (s === null || s === undefined) return 'دائم';
    if (s <= 0) return 'انتهى';
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h ? h + ' ساعة و ' + m + ' دقيقة' : m + ' دقيقة';
  }
  A.pages.security = {
    render: async function(main) {
      try {
        var d = await A.api('admin/security');
        var html = head('الحظر والأمان', 'shield-alert');

        html += '<h2 class="sx-h">حظر الحسابات</h2>';
        var bans = (d.admin_bans || []).filter(function(b) { return b.is_active; });
        html += bans.length ? '' : A.empty('shield-check', 'لا توجد حسابات محظورة', '');
        bans.forEach(function(b) {
          html += '<div class="adm-card sx-item"><div class="sx-row"><b>' + E(b.username || ('#' + b.user_id)) + '</b><small>' + remain(b.remaining) + '</small></div>' +
            '<div class="sx-meta">' + E(b.email || '') + '</div><p class="sx-text">' + E(b.reason || '') + '</p>' +
            '<div class="sx-actions"><button class="adm-btn" data-unban="' + b.user_id + '">رفع الحظر</button></div></div>';
        });

        html += '<h2 class="sx-h">الحظر التصاعدي لتسجيل الدخول</h2>';
        (d.blocks || []).forEach(function(b) {
          html += '<div class="adm-card sx-item"><div class="sx-row"><b dir="ltr">' + E(b.ip_address) + '</b><small>' + remain(b.remaining) + ' · مستوى ' + E(b.block_level) + '</small></div>' +
            '<div class="sx-meta">' + E(b.email || '') + '</div>' +
            '<div class="sx-actions"><button class="adm-btn" data-sec="block" data-act="remove" data-id="' + b.id + '">رفع الحظر</button></div></div>';
        });
        if (!(d.blocks || []).length) html += A.empty('check', 'لا توجد حالات حظر', '');

        html += '<h2 class="sx-h">القائمة السوداء للعناوين (IP)</h2>';
        (d.blacklist || []).forEach(function(b) {
          html += '<div class="adm-card sx-item"><div class="sx-row"><b dir="ltr">' + E(b.ip_address) + '</b><small>' + remain(b.remaining) + '</small></div>' +
            '<p class="sx-text">' + E(b.reason || '') + '</p>' +
            '<div class="sx-actions"><button class="adm-btn" data-sec="blacklist" data-act="remove" data-id="' + b.id + '">إزالة</button></div></div>';
        });
        if (!(d.blacklist || []).length) html += A.empty('check', 'القائمة فارغة', '');

        html += '<h2 class="sx-h">آخر محاولات الدخول الفاشلة</h2><div class="adm-card"><div class="adm-table-wrap" style="overflow-x:auto"><table class="adm-table"><tbody>';
        var seen = {};
        (d.failures || []).forEach(function(f) {
          html += '<tr><td dir="ltr">' + E(f.ip_address) + '</td><td>' + E(f.email || '') + '</td><td>' + A.dateTime(f.attempted_at) + '</td>' +
            '<td>' + (seen[f.ip_address] ? '' : '<button class="adm-btn" data-sec="failure" data-act="remove_ip" data-ip="' + E(f.ip_address) + '">مسح سجل العنوان</button>') + '</td></tr>';
          seen[f.ip_address] = true;
        });
        html += '</tbody></table></div></div>';

        main.innerHTML = html;
        A.icons();
        A.$$('[data-unban]').forEach(function(b) {
          b.addEventListener('click', function() {
            act(b, function() { return post('ban', { action: 'unban', user_id: +b.dataset.unban }); }, 'security', 'تم رفع الحظر');
          });
        });
        A.$$('[data-sec]').forEach(function(b) {
          b.addEventListener('click', function() {
            act(b, function() {
              return post('security-action', { type: b.dataset.sec, act: b.dataset.act, id: +b.dataset.id || 0, ip: b.dataset.ip || '' });
            }, 'security', 'تم التنفيذ');
          });
        });
      } catch (e) { fail(main, e, 'secRetry', 'security'); }
    }
  };

  /* ========== الإشعارات ========== */
  A.pages.notifications = {
    render: async function(main) {
      try {
        var d = await A.api('admin/notifications?limit=50');
        var html = head('الإشعارات', 'bell') +
          '<div class="adm-card sx-item"><h2 class="sx-h">إرسال إشعار جديد</h2>' +
          '<div class="sx-form">' +
          '<select id="ntTarget"><option value="all">كل المستخدمين</option><option value="username">مستخدم واحد باسمه</option></select>' +
          '<input id="ntUser" placeholder="اسم المستخدم" hidden>' +
          '<input id="ntTitle" maxlength="200" placeholder="عنوان الإشعار">' +
          '<textarea id="ntBody" rows="4" maxlength="5000" placeholder="نص الإشعار"></textarea>' +
          '<input id="ntLabel" maxlength="100" placeholder="نص الزر (اختياري)">' +
          '<input id="ntUrl" maxlength="500" placeholder="رابط الزر (اختياري)" dir="ltr">' +
          '<button class="adm-btn primary" id="ntSend">إرسال</button></div></div>' +
          '<h2 class="sx-h">الإشعارات المرسلة (' + A.num(d.total) + ')</h2>';
        var rows = d.notifications || [];
        if (!rows.length) html += A.empty('bell-off', 'لا توجد إشعارات مرسلة', '');
        rows.forEach(function(n) {
          html += '<div class="adm-card sx-item"><div class="sx-row"><b>' + E(n.title) + '</b><small>' + A.dateTime(n.sent_at) + '</small></div>' +
            '<p class="sx-text">' + E(n.body || '') + '</p>' +
            '<div class="sx-meta">' + A.num(n.recipient_count) + ' مستلم · قرأه ' + A.num(n.read_count) + '</div>' +
            '<div class="sx-actions"><button class="adm-btn danger" data-del="' + E(n.message_group_id) + '">حذف للجميع</button></div></div>';
        });
        main.innerHTML = html;
        A.icons();
        A.$('#ntTarget').addEventListener('change', function() { A.$('#ntUser').hidden = this.value !== 'username'; });
        A.$('#ntSend').addEventListener('click', function() {
          var btn = this;
          var title = A.$('#ntTitle').value.trim(), body = A.$('#ntBody').value.trim();
          if (!title || !body) { A.toast('error', 'اكتب العنوان والنص'); return; }
          act(btn, function() {
            return post('notification-send', {
              target: A.$('#ntTarget').value, username: A.$('#ntUser').value.trim(),
              title: title, body: body, action_label: A.$('#ntLabel').value.trim(), action_url: A.$('#ntUrl').value.trim()
            });
          }, 'notifications', 'تم إرسال الإشعار');
        });
        A.$$('[data-del]').forEach(function(b) {
          b.addEventListener('click', function() {
            A.confirm({ title: 'حذف الإشعار', message: 'سيُحذف من عند جميع المستلمين.', confirmText: 'حذف', danger: true,
              onConfirm: async function() { await post('notification-delete', { message_group_id: b.dataset.del }); A.render('notifications'); } });
          });
        });
      } catch (e) { fail(main, e, 'ntRetry', 'notifications'); }
    }
  };
})();
