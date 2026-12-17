/**
 * admin-overview.js — صفحة "نظرة عامة" + صفحة "الخطط والنقاط"
 */
(function(){
  'use strict';
  var A = window.Admin;

  function last7(rows) {
    var map = {};
    (rows || []).forEach(function(r) { map[r.d] = r.n; });
    var out = [];
    for (var i = 6; i >= 0; i--) {
      var d = new Date(Date.now() - i * 86400000);
      var key = d.toISOString().substring(0, 10);
      out.push({ d: key, n: map[key] || 0, label: ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'][d.getUTCDay()] });
    }
    return out;
  }

  function bars(rows, color) {
    var data = last7(rows);
    var max = Math.max.apply(null, data.map(function(x) { return x.n; }).concat([1]));
    return '<div class="adm-bars">' + data.map(function(x) {
      return '<div class="adm-bar-col" title="' + x.d + ': ' + x.n + '"><span class="adm-bar-val">' + x.n + '</span>' +
        '<div class="adm-bar-track"><div class="adm-bar-fill" style="height:' + Math.max(4, Math.round(x.n / max * 100)) + '%;background:' + color + '"></div></div>' +
        '<span class="adm-bar-lbl">' + x.label + '</span></div>';
    }).join('') + '</div>';
  }

  function tile(icon, label, value, tone, sub) {
    return '<div class="adm-tile ' + (tone || '') + '"><span class="adm-tile-icon"><i data-lucide="' + icon + '"></i></span>' +
      '<div class="adm-tile-body"><b>' + value + '</b><span>' + label + '</span>' + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>';
  }

  function userRow(u, mode) {
    var sub = mode === 'recent' ? '<small dir="ltr">' + A.esc(u.email) + '</small>' : '';
    var right = mode === 'recent' ? A.ago(u.created_at) : (mode === 'active' ? (u.page === 'editor' ? 'في المحرر' : 'في لوحة التحكم') : A.ago(u.last_activity_at));
    return '<a class="adm-row" href="/admin/users?u=' + u.id + '" data-open-user="' + u.id + '">' +
      A.avatar(u.username, mode === 'active' ? true : null) +
      '<div class="adm-row-main"><b>' + A.esc(u.username) + '</b>' + sub + '</div>' +
      '<span class="adm-row-end">' + A.esc(right) + (u.project ? '<small dir="ltr">' + A.esc(u.project) + '</small>' : '') + '</span></a>';
  }

  /* ============================================================
     نظرة عامة
     ============================================================ */
  A.pages.overview = {
    render: async function(main) {
      async function load(silent) {
        try {
          var d = await A.a2('overview');
          paint(main, d);
          var pill = A.$('#admOnlineCount'); if (pill) pill.textContent = A.num(d.stats.online_users);
        } catch (e) {
          if (!silent) {
            main.innerHTML = A.errorBox(e.message, 'ovRetry');
            A.icons();
            var r = A.$('#ovRetry'); if (r) r.addEventListener('click', function() { load(false); });
          }
        }
      }
      await load(false);
      A.timers.push(setInterval(function() { if (A.current === 'overview' && !document.hidden) load(true); }, 30000));
    }
  };

  function paint(main, d) {
    var s = d.stats, bp = d.by_plan;
    var totalPlans = (bp.free || 0) + (bp.pro || 0) + (bp.business || 0);
    var h = '';

    h += '<div class="adm-page-head"><div><h1>نظرة عامة</h1><p>صورة مباشرة عن حالة المنصة الآن</p></div>' +
         '<button class="adm-btn ghost" id="ovRefresh"><i data-lucide="refresh-cw"></i> تحديث</button></div>';

    h += '<section class="adm-hero"><h2><i data-lucide="activity"></i> نظرة سريعة على المنصة</h2><div class="adm-hero-grid">';
    [
      ['users', 'إجمالي المستخدمين', s.total_users], ['radio', 'متصلون الآن', s.online_users],
      ['folder', 'المشاريع', s.total_projects], ['file-code', 'الملفات', s.total_files],
      ['user-plus', 'جدد اليوم', s.new_today], ['trending-up', 'جدد هذا الأسبوع', s.new_week],
      ['ban', 'محظورون', s.active_bans], ['shield-alert', 'عناوين IP محظورة', s.blocked_ips],
      ['mail-warning', 'رسائل غير مقروءة', s.unread_messages], ['flag', 'تقارير معلّقة', s.pending_reports]
    ].forEach(function(x) {
      h += '<div class="adm-hero-stat"><b>' + A.num(x[2]) + '</b><span><i data-lucide="' + x[0] + '"></i>' + x[1] + '</span></div>';
    });
    h += '</div></section>';

    h += '<div class="adm-grid cols-4">' +
      tile('smartphone', 'بناءات اليوم', A.num(s.builds_today), 'blue') +
      tile('package', 'بناءات هذا الأسبوع', A.num(s.builds_week), 'blue') +
      tile('gem', 'نقاط في التداول', A.num(s.gold_circulating), 'green', 'صُرف ' + A.num(s.points_spent_week) + ' هذا الأسبوع') +
      tile('credit-card', 'اشتراكات نشطة', A.num(s.active_subscriptions), 'purple') +
      tile('wallet', 'إيراد آخر 30 يوماً', A.money(s.revenue_month_cents), 'green') +
      tile('landmark', 'إجمالي الإيراد', A.money(s.revenue_total_cents), 'green') +
      tile('shield', 'المشرفون', A.num(s.admins), 'blue') +
      tile('users-round', 'جدد آخر 30 يوماً', A.num(s.new_month), 'blue') +
      '</div>';

    h += '<div class="adm-grid cols-2">';
    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="pie-chart"></i> توزيع الخطط</h3></div><div class="adm-plans">';
    [['free', 'مجانية', 'gift'], ['pro', 'Pro', 'crown'], ['business', 'Business', 'building-2']].forEach(function(p) {
      var n = bp[p[0]] || 0, pct = totalPlans ? Math.round(n / totalPlans * 100) : 0;
      h += '<div class="adm-plan-box plan-' + p[0] + '"><div class="adm-plan-top"><i data-lucide="' + p[2] + '"></i><b>' + p[1] + '</b></div>' +
           '<div class="adm-plan-num">' + A.num(n) + '</div><div class="adm-plan-bar"><div style="width:' + pct + '%"></div></div><small>' + pct + '%</small></div>';
    });
    h += '</div></section>';

    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="bar-chart-3"></i> آخر 7 أيام</h3></div>' +
         '<div class="adm-charts"><div><small class="adm-chart-title">تسجيلات جديدة</small>' + bars(d.signups_by_day, 'var(--secondary)') + '</div>' +
         '<div><small class="adm-chart-title">بناءات APK / EXE</small>' + bars(d.builds_by_day, 'var(--accent)') + '</div></div></section>';
    h += '</div>';

    h += '<div class="adm-grid cols-3">';
    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="radio"></i> المتصلون الآن</h3><span class="adm-chip green">' + A.num(d.active_now.length) + '</span></div>';
    h += d.active_now.length ? d.active_now.map(function(u) { return userRow(u, 'active'); }).join('') : A.empty('moon', 'لا أحد متصل الآن', 'يظهر هنا من يتصفح المحرر أو لوحة التحكم.');
    h += '</section>';

    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="user-plus"></i> أحدث المسجلين</h3></div>';
    h += d.recent_users.length ? d.recent_users.map(function(u) { return userRow(u, 'recent'); }).join('') : A.empty('users', 'لا يوجد مسجلون');
    h += '</section>';

    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="hammer"></i> أكثر البنّائين (7 أيام)</h3></div>';
    h += d.top_builders.length ? d.top_builders.map(function(u) {
      return '<a class="adm-row" href="/admin/users?u=' + u.id + '" data-open-user="' + u.id + '">' + A.avatar(u.username) +
        '<div class="adm-row-main"><b>' + A.esc(u.username) + '</b></div><span class="adm-row-end"><b>' + A.num(u.n) + '</b> بناء</span></a>';
    }).join('') : A.empty('hammer', 'لا توجد بناءات بعد');
    h += '</section></div>';

    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="activity"></i> آخر نشاط خلال 24 ساعة</h3></div>';
    h += d.top_active.length ? d.top_active.map(function(u) { return userRow(u, 'activity'); }).join('') : A.empty('activity', 'لا نشاط خلال آخر 24 ساعة');
    h += '</section>';

    main.innerHTML = h;
    A.icons();
    var rf = A.$('#ovRefresh'); if (rf) rf.addEventListener('click', function() { A.render('overview'); });
    A.$$('[data-open-user]', main).forEach(function(a) {
      a.addEventListener('click', function(e) { e.preventDefault(); A.pages.users.openDetail(parseInt(a.getAttribute('data-open-user'), 10)); });
    });
  }

  /* ============================================================
     الخطط والنقاط
     ============================================================ */
  A.pages.plans = {
    render: async function(main) {
      try {
        var d = await A.a2('plans/summary');
        paintPlans(main, d);
      } catch (e) {
        main.innerHTML = A.errorBox(e.message, 'plRetry');
        A.icons();
        var r = A.$('#plRetry'); if (r) r.addEventListener('click', function() { A.render('plans'); });
      }
    }
  };

  var REASONS = {
    starting_grant: 'نقاط البداية', weekly_grant: 'نقاط الأسبوع', spend_apk: 'بناء APK', spend_exe: 'بناء EXE',
    business_apk: 'بناء APK (Business)', business_exe: 'بناء EXE (Business)', refund_spend: 'إرجاع نقاط',
    pro_upgrade_bonus: 'مكافأة الترقية', plan_downgrade: 'انتهاء مزايا Pro', admin_grant: 'منحة إدارية', admin_deduct: 'خصم إداري'
  };

  function paintPlans(main, d) {
    var h = '<div class="adm-page-head"><div><h1>الخطط والنقاط</h1><p>القواعد الحالية والإيرادات وسجل العمليات</p></div>' +
            '<button class="adm-btn ghost" id="plRefresh"><i data-lucide="refresh-cw"></i> تحديث</button></div>';

    h += '<div class="adm-grid cols-4">' +
      tile('wallet', 'إيراد آخر 30 يوماً', A.money(d.revenue_month_cents), 'green') +
      tile('landmark', 'إجمالي الإيراد', A.money(d.revenue_total_cents), 'green') +
      tile('undo-2', 'مبالغ مُستردة', A.money(d.refunded_cents), 'red') +
      tile('gem', 'نقاط في التداول', A.num(d.gold_circulating), 'blue', 'صُرف ' + A.num(d.points_spent_week) + ' هذا الأسبوع') + '</div>';

    var billing = {};
    (d.billing || []).forEach(function(b) { billing[b.plan + ':' + b.billing] = b.n; });
    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="layers"></i> قواعد الخطط</h3><span class="adm-chip">للعرض — تُعدَّل من الكود حالياً</span></div>' +
      '<div class="adm-table-wrap"><table class="adm-table"><thead><tr><th>الخطة</th><th>المستخدمون</th><th>نقاط أسبوعية</th><th>أقصى رصيد</th><th>بناء APK</th><th>بناء EXE</th><th>اشتراكات (شهري / سنوي)</th></tr></thead><tbody>';
    [['free', 'مجانية'], ['pro', 'Pro'], ['business', 'Business']].forEach(function(p) {
      var r = d.rules[p[0]];
      h += '<tr><td data-label="الخطة">' + A.planChip(p[0]) + '</td><td data-label="المستخدمون"><b>' + A.num(d.counts[p[0]] || 0) + '</b></td>' +
        '<td data-label="نقاط أسبوعية">' + (p[0] === 'business' ? 'بدون نقاط' : '+' + r.weekly) + '</td>' +
        '<td data-label="أقصى رصيد">' + (p[0] === 'business' ? '—' : r.max) + '</td>' +
        '<td data-label="بناء APK">' + (p[0] === 'business' ? 'بدون نقاط' : d.costs.apk + ' نقطة') + '</td>' +
        '<td data-label="بناء EXE">' + (p[0] === 'business' ? 'بدون نقاط' : d.costs.exe + ' نقطة') + '</td>' +
        '<td data-label="اشتراكات">' + (p[0] === 'free' ? '—' : A.num(billing[p[0] + ':monthly'] || 0) + ' / ' + A.num(billing[p[0] + ':yearly'] || 0)) + '</td></tr>';
    });
    h += '</tbody></table></div><p class="adm-note">لتخصيص خطة أو حد نقاط لمستخدم معيّن: افتح المستخدم من صفحة "المستخدمون" واختر "الخطة" أو "النقاط".</p></section>';

    h += '<div class="adm-grid cols-2">';
    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="receipt"></i> آخر المدفوعات</h3></div>';
    h += d.payments.length ? '<div class="adm-list">' + d.payments.map(function(p) {
      var st = { succeeded: ['ناجحة', 'green'], failed: ['فاشلة', 'red'], refunded: ['مستردة', 'orange'], pending: ['معلّقة', ''] }[p.status] || [p.status, ''];
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(p.username || '—') + '</b><small>' + A.planLabel(p.plan) + ' ' + A.billingLabel(p.billing) + ' — ' + A.ago(p.paid_at || p.created_at) + '</small></div>' +
        '<span class="adm-chip ' + st[1] + '">' + st[0] + '</span><b dir="ltr">' + A.money(p.amount_cents, p.currency) + '</b></div>';
    }).join('') + '</div>' : A.empty('receipt', 'لا توجد مدفوعات');
    h += '</section>';

    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="hammer"></i> آخر البناءات</h3></div>';
    h += d.builds.length ? '<div class="adm-list">' + d.builds.map(function(b) {
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(b.project_name || '—') + '</b><small>' + A.esc(b.username || '—') + ' — ' + A.ago(b.created_at) + '</small></div>' +
        '<span class="adm-chip">' + A.esc(String(b.type).toUpperCase()) + '</span><span class="adm-chip ' + (b.status === 'success' ? 'green' : 'red') + '">' + (b.status === 'success' ? 'نجح' : 'فشل') + '</span></div>';
    }).join('') + '</div>' : A.empty('hammer', 'لا توجد بناءات');
    h += '</section></div>';

    h += '<section class="adm-card"><div class="adm-card-head"><h3><i data-lucide="history"></i> آخر عمليات النقاط</h3></div>';
    h += d.points_log.length ? '<div class="adm-list">' + d.points_log.map(function(l) {
      return '<div class="adm-line"><div class="adm-line-main"><b>' + A.esc(l.username || '—') + '</b><small>' + A.esc(REASONS[l.reason] || l.reason) + ' — ' + A.ago(l.created_at) + '</small></div>' +
        '<b class="' + (l.delta > 0 ? 'pos' : (l.delta < 0 ? 'neg' : '')) + '" dir="ltr">' + (l.delta > 0 ? '+' : '') + l.delta + '</b><small dir="ltr">= ' + l.balance_after + '</small></div>';
    }).join('') + '</div>' : A.empty('history', 'لا توجد عمليات');
    h += '</section>';

    main.innerHTML = h;
    A.icons();
    var rf = A.$('#plRefresh'); if (rf) rf.addEventListener('click', function() { A.render('plans'); });
  }
})();