/**
 * 10-admin-mini.js — لوحة المشرف المصغّرة داخل لوحة التحكم
 * - تنسيق كامل عبر CSS (بدون أنماط مضمنة) ومتجاوب مع الهاتف
 * - endpoint: admin/stats
 */
(function(){
  'use strict';

  function esc(s){ return Tico.escapeHtml(s); }

  Tico.adminInit = function() {
    var refreshBtn = document.getElementById('adminRefreshBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', function() { Tico.loadAdminPage(); });
  };

  function userRow(u, mode) {
    var initial = esc((u.username || '?').charAt(0).toUpperCase());
    var when = mode === 'recent'
      ? (u.created_at ? Tico.formatRelative(u.created_at) : '—')
      : (u.last_activity_at ? 'نشط ' + Tico.formatRelative(u.last_activity_at) : '—');
    var html = '<div class="adm-row">';
    html += '<span class="adm-avatar ' + (mode === 'active' ? 'green' : '') + '">' + initial + '</span>';
    html += '<div class="adm-row-info"><b>' + esc(u.username) + '</b>';
    if (mode === 'recent') html += '<small dir="ltr">' + esc(u.email) + '</small>';
    html += '</div>';
    html += '<span class="adm-row-time">' + esc(when) + '</span>';
    if (mode === 'active') html += '<span class="adm-live"></span>';
    html += '</div>';
    return html;
  }

  Tico.loadAdminPage = async function() {
    var container = document.getElementById('adminContainer');
    if (!container) return;

    if (!Tico.state.isAdmin) {
      container.innerHTML =
        '<div class="empty-state"><div class="empty-state-icon"><i data-lucide="shield-off"></i></div>' +
        '<h3>غير مصرح</h3><p>هذه الصفحة للمشرفين فقط.</p></div>';
      Tico.refreshIcons();
      return;
    }

    container.innerHTML =
      '<div class="loading-block"><div class="spinner"></div><span class="loading-text">جاري تحميل الإحصائيات...</span></div>';

    try {
      var data = await Tico.api('admin/stats');
      if (!data || !data.success) throw new Error((data && data.message) || 'تعذر التحميل');

      var s = data.stats || {};
      var byPlan = data.by_plan || { free: 0, pro: 0, business: 0 };
      var recentUsers = data.recent_users || [];
      var activeUsers = data.active_users || [];
      var fmt = Tico.formatNumber;

      var html = '';

      // ===== الإحصائيات =====
      html += '<div class="admin-mini-hero">';
      html += '  <h2><i data-lucide="shield-check"></i> نظرة سريعة على المنصة</h2>';
      html += '  <p>المستخدمون والمشاريع والحظر والاشتراكات في مكان واحد.</p>';
      html += '  <div class="admin-mini-stats">';
      [
        { icon: 'users', label: 'إجمالي المستخدمين', val: s.total_users },
        { icon: 'wifi', label: 'متصلون الآن', val: s.online_users },
        { icon: 'folder', label: 'المشاريع', val: s.total_projects },
        { icon: 'file-code', label: 'الملفات', val: s.total_files },
        { icon: 'user-plus', label: 'جدد اليوم', val: s.new_today },
        { icon: 'trending-up', label: 'جدد هذا الأسبوع', val: s.new_week },
        { icon: 'ban', label: 'محظورون', val: s.active_bans },
        { icon: 'shield-alert', label: 'عناوين IP محظورة', val: s.blocked_ips },
        { icon: 'mail-warning', label: 'رسائل غير مقروءة', val: s.unread_messages }
      ].forEach(function(c) {
        html += '<div class="admin-mini-stat"><div class="num">' + fmt(c.val || 0) + '</div><div class="lbl"><i data-lucide="' + c.icon + '"></i> ' + c.label + '</div></div>';
      });
      html += '  </div>';
      html += '  <div class="admin-mini-actions"><a href="/admin" target="_blank" rel="noopener noreferrer" class="btn btn-white"><i data-lucide="external-link"></i> فتح اللوحة الكاملة</a></div>';
      html += '</div>';

      // ===== توزيع الخطط =====
      var total = (byPlan.free || 0) + (byPlan.pro || 0) + (byPlan.business || 0);
      html += '<div class="adm-section">';
      html += '  <div class="adm-section-head"><span class="adm-section-icon green"><i data-lucide="pie-chart"></i></span><div><h3>توزيع الخطط</h3><p>عدد المستخدمين في كل خطة</p></div></div>';
      html += '  <div class="adm-plans">';
      [
        { name: 'Free', count: byPlan.free || 0, color: 'var(--secondary)', icon: 'gift' },
        { name: 'Pro', count: byPlan.pro || 0, color: 'var(--accent)', icon: 'crown' },
        { name: 'Business', count: byPlan.business || 0, color: 'var(--purple)', icon: 'building-2' }
      ].forEach(function(p) {
        var pct = total > 0 ? Math.round(p.count / total * 100) : 0;
        html += '<div class="adm-plan"><div class="adm-plan-head"><i data-lucide="' + p.icon + '" style="color:' + p.color + '"></i><b>' + p.name + '</b></div>';
        html += '<div class="adm-plan-count">' + fmt(p.count) + '</div>';
        html += '<div class="adm-plan-bar"><div style="width:' + pct + '%;background:' + p.color + '"></div></div>';
        html += '<div class="adm-plan-pct">' + fmt(pct) + '%</div></div>';
      });
      html += '  </div></div>';

      // ===== أحدث المسجلين =====
      if (recentUsers.length > 0) {
        html += '<div class="adm-section"><div class="adm-section-head"><span class="adm-section-icon"><i data-lucide="user-plus"></i></span><div><h3>أحدث المسجلين</h3><p>آخر ' + fmt(recentUsers.length) + ' حسابات</p></div></div>';
        recentUsers.forEach(function(u) { html += userRow(u, 'recent'); });
        html += '</div>';
      }

      // ===== الأكثر نشاطاً =====
      if (activeUsers.length > 0) {
        html += '<div class="adm-section"><div class="adm-section-head"><span class="adm-section-icon green"><i data-lucide="activity"></i></span><div><h3>الأكثر نشاطاً</h3><p>خلال آخر 24 ساعة</p></div></div>';
        activeUsers.forEach(function(u) { html += userRow(u, 'active'); });
        html += '</div>';
      }

      // ===== إجراءات سريعة =====
      html += '<div class="adm-section"><div class="adm-section-head"><span class="adm-section-icon purple"><i data-lucide="zap"></i></span><div><h3>إجراءات سريعة</h3><p>انتقل إلى قسم الإدارة</p></div></div>';
      html += '<div class="adm-links">';
      [['users', 'إدارة المستخدمين'], ['shield-alert', 'الحظر والأمان'], ['mail', 'الرسائل'], ['folder-open', 'المشاريع']].forEach(function(l) {
        html += '<a href="/admin" target="_blank" rel="noopener noreferrer" class="btn btn-secondary"><i data-lucide="' + l[0] + '"></i> ' + l[1] + '</a>';
      });
      html += '</div></div>';

      container.innerHTML = html;
      Tico.refreshIcons();

    } catch(e) {
      console.error('admin load:', e);
      container.innerHTML =
        '<div class="empty-state"><div class="empty-state-icon danger"><i data-lucide="alert-triangle"></i></div>' +
        '<h3>تعذر تحميل الإحصائيات</h3><p>' + esc(e.message || 'حاول لاحقاً') + '</p>' +
        '<button type="button" class="btn btn-primary" id="adminRetryBtn"><i data-lucide="refresh-cw"></i> إعادة المحاولة</button></div>';
      Tico.refreshIcons();
      var retry = document.getElementById('adminRetryBtn');
      if (retry) retry.addEventListener('click', Tico.loadAdminPage);
    }
  };

  console.log('[Tico] 10-admin-mini loaded');
})();