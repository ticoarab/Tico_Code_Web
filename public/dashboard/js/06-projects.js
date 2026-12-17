/**
 * 06-projects.js — Home + Projects
 * - Counter animation (0 → value)
 * - Import description properly saved
 * - Number format applied everywhere
 */
(function(){
  'use strict';

  Tico.animateNumberIn = function(el, from, to, duration, formatter) {
    if (!el) return;
    var reducedMotion = false;
    try {
      reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch(e) {}

    if (reducedMotion || duration <= 0 || from === to) {
      el.textContent = formatter ? formatter(to) : String(to);
      return;
    }

    var start = performance.now();
    function tick(now) {
      var progress = Math.min((now - start) / duration, 1);
      var eased = 1 - Math.pow(1 - progress, 3);
      var val = Math.round(from + (to - from) * eased);
      el.textContent = formatter ? formatter(val) : String(val);
      if (progress < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  };

  Tico.loadHomePage = async function() {
    Tico.state.animateStatsNext = true;
    await Tico.loadProjectsData();
    Tico.loadUserStats();
    Tico.renderRecentProjects();
  };

  Tico.loadProjectsPage = async function() {
    Tico.state.animateCountNext = true;
    await Tico.loadProjectsData();
    Tico.renderProjectsGrid();
  };

  Tico.loadProjectsData = async function() {
    try {
      var data = await Tico.api('get-projects');
      Tico.state.projects = (data && data.projects) || [];
      Tico.state.projectsLoaded = true;
    } catch(e) {
      console.error('loadProjects:', e);
      Tico.state.projects = [];
    }
  };

  Tico.loadUserStats = async function() {
    var stats = { projects: Tico.state.projects.length, files: 0 };
    try {
      var data = await Tico.api('get-user-stats');
      if (data && data.stats) {
        stats.projects = data.stats.projects || 0;
        stats.files = data.stats.files || 0;
      }
    } catch(e) {}
    Tico.renderStats(stats);
  };

  Tico.renderStats = function(stats) {
    var el = document.getElementById('statsRow');
    if (!el) return;
    stats = stats || {};

    var projectsVal = stats.projects || 0;
    var filesVal = stats.files || 0;

    el.innerHTML =
      '<div class="stat-item">' +
        '<span class="stat-icon-wrap"><i data-lucide="folder"></i></span>' +
        '<div class="stat-content">' +
          '<span class="stat-number" data-stat="projects">' + Tico.formatNumber(0) + '</span>' +
          '<span class="stat-label">مشروع</span>' +
        '</div>' +
      '</div>' +
      '<div class="stat-item">' +
        '<span class="stat-icon-wrap"><i data-lucide="file-code"></i></span>' +
        '<div class="stat-content">' +
          '<span class="stat-number" data-stat="files">' + Tico.formatNumber(0) + '</span>' +
          '<span class="stat-label">ملف</span>' +
        '</div>' +
      '</div>';

    Tico.refreshIcons();

    var projectsEl = el.querySelector('[data-stat="projects"]');
    var filesEl = el.querySelector('[data-stat="files"]');

    var shouldAnimate = !!Tico.state.animateStatsNext;
    Tico.state.animateStatsNext = false;

    if (shouldAnimate) {
      setTimeout(function() {
        Tico.animateNumberIn(projectsEl, 0, projectsVal, 1400, Tico.formatNumber);
        Tico.animateNumberIn(filesEl, 0, filesVal, 1400, Tico.formatNumber);
      }, 250);
    } else {
      if (projectsEl) projectsEl.textContent = Tico.formatNumber(projectsVal);
      if (filesEl) filesEl.textContent = Tico.formatNumber(filesVal);
    }
  };

  Tico.renderRecentProjects = function() {
    var el = document.getElementById('recentProjectsGrid');
    if (!el) return;

    var projects = Tico.state.projects.slice(0, 3);

    if (projects.length === 0) {
      el.innerHTML = Tico.buildEmptyState(true);
      Tico.refreshIcons();
      return;
    }

    el.innerHTML = projects.map(function(p) {
      return Tico.buildProjectCardHtml(p);
    }).join('');

    Tico.refreshIcons();
    Tico.attachProjectEvents(el);
  };

  Tico.getFilteredProjects = function() {
    var list = Tico.state.projects.slice();

    if (Tico.state.searchQuery) {
      var q = Tico.state.searchQuery.toLowerCase();
      list = list.filter(function(p) {
        var n = (p.project_name || '').toLowerCase();
        var d = (p.project_description || '').toLowerCase();
        return n.indexOf(q) !== -1 || d.indexOf(q) !== -1;
      });
    }

    var so = Tico.state.sortOrder;
    function t(v) { var d = v ? new Date(String(v).replace(' ', 'T') + (/Z$|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')) : null; return d && !isNaN(d.getTime()) ? d.getTime() : 0; }
    function created(p) { return t(p.created_at); }
    function modified(p) { return t(p.last_saved_at) || created(p); }
    function opened(p) { return t(p.last_opened_at) || modified(p); }
    var sorters = {
      newest: function(a, b) { return created(b) - created(a); },
      oldest: function(a, b) { return created(a) - created(b); },
      modified: function(a, b) { return modified(b) - modified(a); },
      modified_old: function(a, b) { return modified(a) - modified(b); },
      opened: function(a, b) { return opened(b) - opened(a); },
      opened_old: function(a, b) { return opened(a) - opened(b); },
      name: function(a, b) { return (a.project_name || '').localeCompare(b.project_name || '', 'ar'); }
    };
    list.sort(sorters[so] || sorters.newest);

    return list;
  };

  Tico.renderProjectLimitStatus = function() {
    var container = document.getElementById('projectLimitContainer');
    if (!container) return;

    var plan = Tico.state.plan;
    var limits = Tico.const.PLAN_LIMITS[plan];
    var max = limits.maxProjects;
    var current = Tico.state.projects.length;

    if (max === -1) {
      container.innerHTML = '';
      return;
    }

    var percent = (current / max) * 100;
    var remaining = max - current;

    if (percent < 60) {
      container.innerHTML = '';
      return;
    }

    var level = 'warning';
    var icon = 'alert-triangle';
    var title = '';
    var message = '';

    if (percent >= 100) {
      level = 'danger';
      icon = 'alert-circle';
      title = 'وصلت للحد الأقصى';
      message = 'لا يمكنك إنشاء مشاريع جديدة — وصلت لحد ' + Tico.formatNumber(max) + ' مشروع في الخطة الحالية.';
    } else if (percent >= 85) {
      level = 'critical';
      title = 'اقتربت جداً من الحد';
      message = 'لديك ' + Tico.formatNumber(remaining) + ' مشروع متبقٍ فقط من أصل ' + Tico.formatNumber(max) + '.';
    } else {
      title = 'تنبيه';
      message = 'لديك ' + Tico.formatNumber(remaining) + ' مشروع متبقٍ من أصل ' + Tico.formatNumber(max) + '.';
    }

    var upgradeLink = (plan === 'free')
      ? ' <a href="/dashboard/subscription" data-nav="subscription" class="pl-upgrade-link">ترقية إلى Pro للحصول على ' + Tico.formatNumber(100) + ' مشروع ←</a>'
      : '';

    var barWidth = Math.min(100, percent);

    container.innerHTML =
      '<div class="project-limit-card ' + level + '">' +
        '<div class="pl-head">' +
          '<span class="pl-icon"><i data-lucide="' + icon + '"></i></span>' +
          '<div class="pl-head-text">' +
            '<span class="pl-title">' + title + '</span>' +
            '<span class="pl-count">' + Tico.formatNumber(current) + ' / ' + Tico.formatNumber(max) + ' مشروع</span>' +
          '</div>' +
        '</div>' +
        '<div class="pl-progress">' +
          '<div class="pl-progress-fill ' + level + '" style="width:' + barWidth + '%"></div>' +
        '</div>' +
        '<p class="pl-message">' + message + upgradeLink + '</p>' +
      '</div>';

    Tico.refreshIcons();
  };

  Tico.renderProjectsGrid = function() {
    var el = document.getElementById('projectsGrid');
    if (!el) return;

    var countLabel = document.getElementById('projectsCountLabel');
    var c = Tico.state.projects.length;
    var lim = Tico.const.PLAN_LIMITS[Tico.state.plan].maxProjects;

    var shouldAnimate = !!Tico.state.animateCountNext;
    Tico.state.animateCountNext = false;

    if (countLabel) {
      countLabel.classList.remove('warn-yellow', 'warn-orange', 'warn-red');
      if (lim !== -1) {
        var pct = (c / lim) * 100;
        if (pct >= 100) countLabel.classList.add('warn-red');
        else if (pct >= 85) countLabel.classList.add('warn-orange');
        else if (pct >= 60) countLabel.classList.add('warn-yellow');
      }

      if (shouldAnimate) {
        setTimeout(function() {
          Tico.animateNumberIn(countLabel, 0, c, 1400, function(val) {
            if (lim === -1) return Tico.formatNumber(val) + ' مشروع (غير محدود)';
            return Tico.formatNumber(val) + ' / ' + Tico.formatNumber(lim) + ' مشروع';
          });
        }, 250);
      } else {
        if (lim === -1) {
          countLabel.textContent = Tico.formatNumber(c) + ' مشروع (غير محدود)';
        } else {
          countLabel.textContent = Tico.formatNumber(c) + ' / ' + Tico.formatNumber(lim) + ' مشروع';
        }
      }
    }

    Tico.renderProjectLimitStatus();

    var list = Tico.getFilteredProjects();

    if (list.length === 0) {
      if (Tico.state.projects.length === 0) {
        el.innerHTML = Tico.buildEmptyState(false);
      } else {
        el.innerHTML =
          '<div class="empty-state">' +
            '<div class="empty-state-icon"><i data-lucide="search-x"></i></div>' +
            '<h3>لا نتائج</h3>' +
            '<p>لم نجد مشاريع تطابق بحثك.</p>' +
          '</div>';
      }
      Tico.refreshIcons();
      return;
    }

    el.innerHTML = list.map(function(p) {
      return Tico.buildProjectCardHtml(p);
    }).join('');

    Tico.refreshIcons();
    Tico.attachProjectEvents(el);
  };

  Tico.projectExtBadge = function(p) {
    if (p.source === 'import') {
      var ext = String(p.source_ext || 'html').toUpperCase();
      return '<span class="proj-ext-badge" title="مشروع مستورد من ملف ' + Tico.escapeHtml(ext) + '">' +
               '<i data-lucide="file-code-2"></i><b>' + Tico.escapeHtml(ext) + '</b><em>مستورد</em>' +
             '</span>';
    }
    if (p.source === 'admin_gift') {
      return '<span class="proj-ext-badge gift" title="مشروع هدية من الإدارة"><i data-lucide="gift"></i><em>هدية</em></span>';
    }
    return '';
  };

  Tico.buildProjectCardHtml = function(p) {
    var dateStr = Tico.formatDate(p.created_at);
    var saved = p.last_saved_at ? Tico.formatRelative(String(p.last_saved_at).replace(' ', 'T') + 'Z') : '';
    var desc = (p.project_description || '').trim();
    var banned = p.is_banned
      ? '<span class="proj-ban-badge" title="هذا المشروع محظور من الإدارة"><i data-lucide="ban"></i>محظور</span>'
      : '';

    return '' +
      '<div class="project-card' + (p.is_banned ? ' is-banned' : '') + '" data-project-id="' + p.id + '">' +
        '<div class="project-card-body">' +
          '<div class="project-card-head">' +
            '<span class="project-icon"><i data-lucide="folder"></i></span>' +
            '<div class="project-menu-wrap">' +
              '<button type="button" class="project-menu-btn" data-project-menu="' + p.id + '" aria-label="خيارات">' +
                '<i data-lucide="more-vertical"></i>' +
              '</button>' +
              '<div class="project-menu-dropdown" data-project-menu-dropdown="' + p.id + '">' +
                Tico.projectMenuItemsHtml(p.id) +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="project-title" title="' + Tico.escapeHtml(p.project_name) + '">' + Tico.escapeHtml(p.project_name) + banned + '</div>' +
          '<div class="project-desc' + (desc ? '' : ' empty') + '"' + (desc ? ' title="' + Tico.escapeHtml(desc) + '"' : '') + '>' + Tico.escapeHtml(desc || 'لا يوجد وصف') + '</div>' +
          '<div class="project-meta">' +
            '<span class="proj-date"><i data-lucide="calendar"></i>' + dateStr + '</span>' +
            Tico.projectExtBadge(p) +
          '</div>' +
          (saved ? '<div class="project-saved"><i data-lucide="save"></i>آخر حفظ ' + saved + '</div>' : '') +
        '</div>' +
      '</div>';
  };

  Tico.projectMenuItemsHtml = function(id) {
    function item(action, icon, label, danger) {
      return '<button type="button" class="project-menu-item' + (danger ? ' danger' : '') + '" data-project-action="' + action + '" data-project-id="' + id + '">' +
        '<i data-lucide="' + icon + '"></i><span>' + label + '</span></button>';
    }
    return item('open', 'folder-open', 'فتح المشروع') +
      item('newtab', 'external-link', 'فتح في تبويب جديد') +
      item('edit', 'pencil', 'تعديل المشروع') +
      item('html-export', 'download', 'تصدير HTML') +
      item('copy-link', 'link', 'نسخ رابط المشروع') +
      '<div class="project-menu-divider"></div>' +
      item('delete', 'trash-2', 'حذف المشروع', true);
  };

  Tico.buildEmptyState = function(isHome) {
    return '' +
      '<div class="empty-state">' +
        '<div class="empty-state-icon"><i data-lucide="folder-x"></i></div>' +
        '<h3>لا توجد مشاريع بعد</h3>' +
        '<p>' + (isHome
          ? 'ابدأ بإنشاء مشروعك الأول واستكشف إمكانيات المنصة.'
          : 'أنشئ مشروعك الأول لتبدأ العمل.') + '</p>' +
        '<button type="button" class="btn btn-primary" data-action="new-project">' +
          '<i data-lucide="plus-circle"></i><span>مشروع جديد</span>' +
        '</button>' +
      '</div>';
  };

  Tico.closeAllProjectMenus = function() {
    Tico.$$('.project-menu-dropdown.open').forEach(function(d) { d.classList.remove('open'); });
    Tico.$$('.project-menu-btn.active').forEach(function(b) { b.classList.remove('active'); });
  };

  Tico.runProjectAction = async function(action, project) {
    if (!project) return;
    if (action === 'open') {
      if (project.project_identifier) window.location.href = '/editor?project=' + encodeURIComponent(project.project_identifier);
    } else if (action === 'edit') {
      Tico.openEditProjectModal(project);
    } else if (action === 'html-export') {
      await Tico.quickExportHTML(project);
    } else if (action === 'newtab') {
      if (project.project_identifier) window.open('/editor?project=' + encodeURIComponent(project.project_identifier), '_blank', 'noopener');
    } else if (action === 'copy-link') {
      var url = window.location.origin + '/editor?project=' + encodeURIComponent(project.project_identifier);
      var ok = false;
      try { await navigator.clipboard.writeText(url); ok = true; } catch (e) {}
      Tico.toast(ok ? 'success' : 'info', ok ? 'تم نسخ رابط المشروع (يفتح لك فقط)' : url, ok ? 2200 : 6000);
    } else if (action === 'delete') {
      Tico.openDeleteProjectModal(project);
    }
  };

  /* ---------- القائمة المخصصة بالنقر الأيمن / الضغط المطوّل ---------- */
  var ctxMenu = null;
  function closeCtx() {
    if (ctxMenu && ctxMenu.parentNode) ctxMenu.parentNode.removeChild(ctxMenu);
    ctxMenu = null;
  }
  Tico.openProjectContextMenu = function(project, x, y) {
    closeCtx();
    Tico.closeAllProjectMenus();
    ctxMenu = document.createElement('div');
    ctxMenu.className = 'project-ctx-menu';
    ctxMenu.setAttribute('role', 'menu');
    ctxMenu.innerHTML = '<div class="project-ctx-title">' + Tico.escapeHtml(project.project_name) + '</div>' + Tico.projectMenuItemsHtml(project.id);
    document.body.appendChild(ctxMenu);
    Tico.refreshIcons();
    var w = ctxMenu.offsetWidth, h = ctxMenu.offsetHeight;
    var left = Math.min(x, window.innerWidth - w - 8);
    var top = Math.min(y, window.innerHeight - h - 8);
    ctxMenu.style.left = Math.max(8, left) + 'px';
    ctxMenu.style.top = Math.max(8, top) + 'px';
    ctxMenu.addEventListener('click', async function(e) {
      var b = e.target.closest('[data-project-action]');
      if (!b) return;
      var act = b.getAttribute('data-project-action');
      closeCtx();
      await Tico.runProjectAction(act, project);
    });
  };
  document.addEventListener('click', closeCtx);
  document.addEventListener('scroll', closeCtx, true);
  window.addEventListener('resize', closeCtx);
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') closeCtx(); });
  document.addEventListener('contextmenu', function(e) {
    if (!e.target.closest('.project-ctx-menu')) closeCtx();
  });

  Tico.attachProjectEvents = function(grid) {
    if (!grid) return;

    grid.querySelectorAll('.project-card').forEach(function(card) {
      var pid = parseInt(card.getAttribute('data-project-id'), 10);
      function proj() { return Tico.state.projects.find(function(x) { return x.id === pid; }); }
      // النقر الأيمن
      card.addEventListener('contextmenu', function(e) {
        e.preventDefault();
        var p = proj();
        if (p) Tico.openProjectContextMenu(p, e.clientX, e.clientY);
      });
      // الضغط المطوّل على الجوال
      var timer = null, sx = 0, sy = 0, fired = false;
      card.addEventListener('touchstart', function(e) {
        if (e.touches.length !== 1) return;
        fired = false; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        timer = setTimeout(function() {
          var p = proj();
          if (p) { fired = true; Tico.openProjectContextMenu(p, sx, sy); }
        }, 550);
      }, { passive: true });
      card.addEventListener('touchmove', function(e) {
        var t = e.touches[0];
        if (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10) clearTimeout(timer);
      }, { passive: true });
      ['touchend', 'touchcancel'].forEach(function(n) {
        card.addEventListener(n, function(e) { clearTimeout(timer); if (fired) e.preventDefault(); });
      });
    });

    grid.querySelectorAll('[data-project-menu]').forEach(function(btn) {
      btn.addEventListener('click', function(e) {
        e.stopPropagation();
        var id = btn.getAttribute('data-project-menu');
        var dropdown = grid.querySelector('[data-project-menu-dropdown="' + id + '"]');

        var wasOpen = dropdown && dropdown.classList.contains('open');
        Tico.closeAllProjectMenus();

        if (!wasOpen && dropdown) {
          dropdown.classList.add('open');
          btn.classList.add('active');
        }
      });
    });

    grid.querySelectorAll('[data-project-action]').forEach(function(btn) {
      btn.addEventListener('click', async function(e) {
        e.stopPropagation();
        var action = btn.getAttribute('data-project-action');
        var projectId = parseInt(btn.getAttribute('data-project-id'), 10);
        var project = Tico.state.projects.find(function(x) { return x.id === projectId; });
        if (!project) return;

        Tico.closeAllProjectMenus();
        await Tico.runProjectAction(action, project);
      });
    });

    grid.querySelectorAll('.project-card').forEach(function(card) {
      card.addEventListener('click', function(e) {
        if (e.target.closest('[data-project-menu]')) return;
        if (e.target.closest('[data-project-menu-dropdown]')) return;
        var projectId = parseInt(card.getAttribute('data-project-id'), 10);
        var project = Tico.state.projects.find(function(x) { return x.id === projectId; });
        if (project && project.project_identifier) {
          window.location.href = '/editor?project=' + encodeURIComponent(project.project_identifier);
        }
      });
    });
  };

  Tico.quickExportHTML = async function(project) {
    if (!project || !project.id) return;

    Tico.toast('info', 'جاري تصدير "' + project.project_name + '"...', 2500);

    try {
      var res = await fetch(
        Tico.const.API + 'export-project?id=' + project.id + '&format=html',
        { credentials: 'include' }
      );

      if (!res.ok) {
        var data = await res.json().catch(function(){ return null; });
        throw new Error((data && data.message) || ('HTTP ' + res.status));
      }

      var htmlText = await res.text();
      var safeName = (project.project_name || 'project')
        .replace(/[^\w\u0600-\u06FF\-]/g, '_')
        .substring(0, 80);

      var blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = safeName + '.html';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);

      try {
        await Tico.api('exports/log', {
          method: 'POST',
          body: {
            project_id: project.id,
            project_name: project.project_name || '',
            type: 'html',
            file_size: htmlText.length,
            file_name: safeName + '.html',
            status: 'success',
            error_message: null
          }
        });
      } catch (logErr) {
        console.warn('[QuickExport] log failed:', logErr);
      }

      Tico.toast('success', 'تم تصدير "' + project.project_name + '"');
    } catch (err) {
      console.error('[QuickExport] failed:', err);
      Tico.toast('error', 'فشل التصدير: ' + (err.message || 'خطأ غير معروف'), 5000);
    }
  };

  Tico.openCreateProjectModal = function() {
    var form = document.getElementById('createProjectForm');
    if (form) form.reset();
    Tico.updateCharCount('#newProjectName', '#newProjectNameCount', Tico.const.MAX_NAME);
    Tico.updateCharCount('#newProjectDesc', '#newProjectDescCount', Tico.const.MAX_DESC);
    var err = document.getElementById('newProjectNameError');
    if (err) err.classList.remove('show');
    Tico.resetBtn(document.getElementById('createProjectSubmitBtn'), 'إنشاء', 'check');
    Tico.modal.open('createProjectModal');
  };

  function initCreateProject() {
    var nameInput = document.getElementById('newProjectName');
    var descInput = document.getElementById('newProjectDesc');
    var form = document.getElementById('createProjectForm');

    if (nameInput) nameInput.addEventListener('input', function() {
      Tico.updateCharCount('#newProjectName', '#newProjectNameCount', Tico.const.MAX_NAME);
    });
    if (descInput) descInput.addEventListener('input', function() {
      Tico.updateCharCount('#newProjectDesc', '#newProjectDescCount', Tico.const.MAX_DESC);
    });

    if (form) form.addEventListener('submit', async function(e) {
      e.preventDefault();
      var btn = document.getElementById('createProjectSubmitBtn');
      var name = nameInput.value.trim();
      var desc = descInput.value.trim();
      var err = document.getElementById('newProjectNameError');

      if (name.length < 2) {
        if (err) { err.querySelector('span').textContent = 'الاسم قصير جداً'; err.classList.add('show'); }
        return;
      }
      if (name.length > Tico.const.MAX_NAME) {
        if (err) { err.querySelector('span').textContent = 'الاسم طويل جداً'; err.classList.add('show'); }
        return;
      }
      if (desc.length > Tico.const.MAX_DESC) {
        Tico.toast('error', 'الوصف يجب ألا يتجاوز ' + Tico.formatNumber(Tico.const.MAX_DESC) + ' حرفاً');
        return;
      }

      var lim = Tico.const.PLAN_LIMITS[Tico.state.plan].maxProjects;
      if (lim !== -1 && Tico.state.projects.length >= lim) {
        Tico.toast('error', 'وصلت للحد الأقصى (' + Tico.formatNumber(lim) + ' مشروع). قم بترقية خطتك أو احذف مشروعاً.');
        return;
      }

      if (err) err.classList.remove('show');
      Tico.setBtnLoading(btn, 'جاري الإنشاء...');

      try {
        var data = await Tico.api('create-project', {
          method: 'POST',
          body: { project_name: name, project_description: desc }
        });

        if (data && data.project && data.project.project_identifier) {
          Tico.toast('success', 'تم إنشاء المشروع! جاري فتح المحرر...');
          Tico.modal.close('createProjectModal');
          setTimeout(function() {
            window.location.href = '/editor?project=' + encodeURIComponent(data.project.project_identifier);
          }, 500);
        } else {
          throw new Error('فشل الإنشاء');
        }
      } catch(err2) {
        Tico.toast('error', err2.message || 'فشل الإنشاء');
        Tico.resetBtn(btn);
      }
    });
  }

  Tico.openEditProjectModal = function(project) {
    Tico.state.editingProjectId = project.id;
    var nameInput = document.getElementById('editProjectName');
    var descInput = document.getElementById('editProjectDesc');
    if (nameInput) nameInput.value = project.project_name || '';
    if (descInput) descInput.value = project.project_description || '';
    Tico.updateCharCount('#editProjectName', '#editProjectNameCount', Tico.const.MAX_NAME);
    Tico.updateCharCount('#editProjectDesc', '#editProjectDescCount', Tico.const.MAX_DESC);
    Tico.resetBtn(document.getElementById('editProjectSubmitBtn'), 'حفظ', 'save');
    Tico.modal.open('editProjectModal');
  };

  function initEditProject() {
    var nameInput = document.getElementById('editProjectName');
    var descInput = document.getElementById('editProjectDesc');
    var form = document.getElementById('editProjectForm');

    if (nameInput) nameInput.addEventListener('input', function() {
      Tico.updateCharCount('#editProjectName', '#editProjectNameCount', Tico.const.MAX_NAME);
    });
    if (descInput) descInput.addEventListener('input', function() {
      Tico.updateCharCount('#editProjectDesc', '#editProjectDescCount', Tico.const.MAX_DESC);
    });

    if (form) form.addEventListener('submit', async function(e) {
      e.preventDefault();
      if (!Tico.state.editingProjectId) return;

      var btn = document.getElementById('editProjectSubmitBtn');
      var name = nameInput.value.trim();
      var desc = descInput.value.trim();

      if (name.length < 2) { Tico.toast('error', 'الاسم قصير'); return; }
      if (name.length > Tico.const.MAX_NAME) {
        Tico.toast('error', 'الاسم يجب ألا يتجاوز ' + Tico.formatNumber(Tico.const.MAX_NAME) + ' حرفاً');
        return;
      }
      if (desc.length > Tico.const.MAX_DESC) {
        Tico.toast('error', 'الوصف يجب ألا يتجاوز ' + Tico.formatNumber(Tico.const.MAX_DESC) + ' حرفاً');
        return;
      }

      Tico.setBtnLoading(btn, 'جاري الحفظ...');
      try {
        await Tico.api('update-project', {
          method: 'POST',
          body: {
            project_id: Tico.state.editingProjectId,
            project_name: name,
            project_description: desc
          }
        });
        Tico.toast('success', 'تم تحديث المشروع');
        Tico.modal.close('editProjectModal');
        await Tico.loadProjectsData();
        if (Tico.state.currentPage === 'projects') Tico.renderProjectsGrid();
        if (Tico.state.currentPage === 'home') Tico.renderRecentProjects();
      } catch(err) {
        Tico.toast('error', err.message || 'فشل');
        Tico.resetBtn(btn);
      }
    });
  }

  Tico.openDeleteProjectModal = function(project) {
    Tico.state.deletingProjectId = project.id;
    var el = document.getElementById('deleteProjectNameDisplay');
    if (el) el.textContent = project.project_name || '—';
    Tico.resetBtn(document.getElementById('deleteProjectConfirmBtn'), 'نعم، احذف', 'trash-2');
    Tico.modal.open('deleteProjectModal');
  };

  function initDeleteProject() {
    var btn = document.getElementById('deleteProjectConfirmBtn');
    if (!btn) return;

    btn.addEventListener('click', async function() {
      if (!Tico.state.deletingProjectId) return;
      Tico.setBtnLoading(btn, 'جاري الحذف...');

      try {
        await Tico.api('delete-project', {
          method: 'POST',
          body: { project_id: Tico.state.deletingProjectId }
        });
        Tico.toast('success', 'تم حذف المشروع');
        Tico.modal.close('deleteProjectModal');
        Tico.state.deletingProjectId = null;
        await Tico.loadProjectsData();
        if (Tico.state.currentPage === 'projects') Tico.renderProjectsGrid();
        if (Tico.state.currentPage === 'home') Tico.loadHomePage();
      } catch(err) {
        Tico.toast('error', err.message || 'فشل');
        Tico.resetBtn(btn);
      }
    });
  }

  function formatBytes(bytes) {
    if (bytes === 0) return Tico.formatNumber(0) + ' بايت';
    if (bytes < 1024) return Tico.formatNumber(bytes) + ' بايت';
    if (bytes < 1024 * 1024) return Tico.convertDigits((bytes / 1024).toFixed(1)) + ' كيلوبايت';
    return Tico.convertDigits((bytes / (1024 * 1024)).toFixed(2)) + ' ميجابايت';
  }

  function countLines(text) {
    if (!text) return 0;
    return text.split(/\r\n|\r|\n/).length;
  }

  function formatFileDate() {
    try {
      return Tico.formatDate(new Date().toISOString());
    } catch(e) {
      return Tico.formatDate(null);
    }
  }

  function updateImportFileCard(file) {
    var card = document.getElementById('importFileCard');
    var dropZone = document.getElementById('importDropZone');

    if (!file || !Tico.state.importContent) {
      if (card) card.style.display = 'none';
      if (dropZone) dropZone.style.display = 'flex';
      return;
    }

    if (dropZone) dropZone.style.display = 'none';
    if (card) card.style.display = 'block';

    var nameEl = document.getElementById('importFileName');
    if (nameEl) nameEl.textContent = file.name;

    var metaEl = document.getElementById('importFileMeta');
    if (metaEl) {
      var ext = (file.name.split('.').pop() || '').toUpperCase();
      metaEl.innerHTML = '<i data-lucide="file-code-2" style="width:12px;height:12px;vertical-align:middle;"></i> ملف ' +
        Tico.escapeHtml(ext) + ' · ' + formatBytes(file.size);
    }

    var statsEl = document.getElementById('importFileStats');
    if (statsEl) {
      var lines = countLines(Tico.state.importContent);
      var chars = Tico.state.importContent.length;
      statsEl.innerHTML =
        '<div class="file-stat-item"><i data-lucide="file-text"></i><span>' + Tico.formatNumber(lines) + ' سطر</span></div>' +
        '<div class="file-stat-item"><i data-lucide="type"></i><span>' + Tico.formatNumber(chars) + ' حرف</span></div>' +
        '<div class="file-stat-item"><i data-lucide="calendar"></i>' + formatFileDate() + '</div>';
    }

    Tico.refreshIcons();
  }

  Tico.openImportProjectModal = function() {
    Tico.state.importFile = null;
    Tico.state.importContent = null;

    var form = document.getElementById('importProjectForm');
    if (form) form.reset();

    updateImportFileCard(null);

    var dropZone = document.getElementById('importDropZone');
    if (dropZone) {
      var spans = dropZone.querySelectorAll('span');
      if (spans.length > 0) {
        spans[spans.length - 1].textContent = 'أو اسحب وأفلت — حد أقصى ' + Tico.formatNumber(5) + ' ميجابايت';
      }
    }

    var nameInput = document.getElementById('importProjectName');
    if (nameInput) nameInput.value = '';
    var descInput = document.getElementById('importProjectDesc');
    if (descInput) descInput.value = '';

    Tico.updateCharCount('#importProjectName', '#importProjectNameCount', Tico.const.MAX_NAME);
    // ✅ إصلاح: تحديث عداد الوصف
    Tico.updateCharCount('#importProjectDesc', '#importProjectDescCount', Tico.const.MAX_DESC);
    Tico.resetBtn(document.getElementById('importProjectSubmitBtn'), 'استيراد وفتح', 'download');
    Tico.modal.open('importProjectModal');
  };

  function extractHtmlParts(html) {
    var h = html, css = '', js = '';
    var styles = [], scripts = [];

    h = h.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, function(m, content) {
      styles.push(content); return '';
    });
    h = h.replace(/<script[^>]*>([\s\S]*?)<\/script>/gi, function(m, content) {
      if (!/src\s*=/.test(m)) scripts.push(content);
      return '';
    });

    css = styles.join('\n\n');
    js = scripts.join('\n\n');
    return { html: h.trim(), css: css, js: js };
  }

  function handleImportFile(file) {
    if (!file) return;
    var name = file.name.toLowerCase();
    if (!name.endsWith('.html') && !name.endsWith('.htm')) {
      Tico.toast('error', 'يرجى اختيار ملف HTML فقط');
      return;
    }
    if (file.size > Tico.const.MAX_FILE_SIZE) {
      Tico.toast('error', 'حجم الملف كبير جداً (الحد ' + Tico.formatNumber(5) + ' ميجابايت)');
      return;
    }

    var reader = new FileReader();
    reader.onload = function(e) {
      Tico.state.importFile = file;
      Tico.state.importContent = String(e.target.result || '');

      updateImportFileCard(file);

      var nameInput = document.getElementById('importProjectName');
      if (nameInput && !nameInput.value) {
        nameInput.value = file.name.replace(/\.[^.]+$/, '').substring(0, Tico.const.MAX_NAME);
        Tico.updateCharCount('#importProjectName', '#importProjectNameCount', Tico.const.MAX_NAME);
      }
    };
    reader.readAsText(file);
  }

  function initImportProject() {
    var form = document.getElementById('importProjectForm');
    var dropZone = document.getElementById('importDropZone');
    var fileInput = document.getElementById('importFileInput');
    var replaceBtn = document.getElementById('importFileReplaceBtn');
    var removeBtn = document.getElementById('importFileRemoveBtn');
    var fileCard = document.getElementById('importFileCard');
    var nameInput = document.getElementById('importProjectName');
    var descInput = document.getElementById('importProjectDesc');

    if (dropZone && fileInput) {
      dropZone.addEventListener('click', function() { fileInput.click(); });
      dropZone.addEventListener('dblclick', function(e) {
        e.preventDefault();
        fileInput.click();
      });
    }

    if (fileInput) {
      fileInput.addEventListener('change', function() {
        if (fileInput.files && fileInput.files[0]) handleImportFile(fileInput.files[0]);
      });
    }

    if (dropZone) {
      ['dragenter', 'dragover'].forEach(function(ev) {
        dropZone.addEventListener(ev, function(e) {
          e.preventDefault(); e.stopPropagation();
          dropZone.classList.add('dragover');
        });
      });
      ['dragleave', 'drop'].forEach(function(ev) {
        dropZone.addEventListener(ev, function(e) {
          e.preventDefault(); e.stopPropagation();
          dropZone.classList.remove('dragover');
        });
      });
      dropZone.addEventListener('drop', function(e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleImportFile(e.dataTransfer.files[0]);
        }
      });
    }

    if (fileCard && fileInput) {
      ['dragenter', 'dragover'].forEach(function(ev) {
        fileCard.addEventListener(ev, function(e) {
          e.preventDefault(); e.stopPropagation();
          fileCard.classList.add('dragover');
        });
      });
      ['dragleave', 'drop'].forEach(function(ev) {
        fileCard.addEventListener(ev, function(e) {
          e.preventDefault(); e.stopPropagation();
          fileCard.classList.remove('dragover');
        });
      });
      fileCard.addEventListener('drop', function(e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
          handleImportFile(e.dataTransfer.files[0]);
        }
      });
      fileCard.addEventListener('dblclick', function(e) {
        e.preventDefault();
        fileInput.click();
      });
    }

    if (replaceBtn && fileInput) {
      replaceBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        fileInput.click();
      });
    }

    if (removeBtn) {
      removeBtn.addEventListener('click', function(e) {
        e.stopPropagation();
        Tico.state.importFile = null;
        Tico.state.importContent = null;
        updateImportFileCard(null);
        if (fileInput) fileInput.value = '';
      });
    }

    if (nameInput) nameInput.addEventListener('input', function() {
      Tico.updateCharCount('#importProjectName', '#importProjectNameCount', Tico.const.MAX_NAME);
    });

    if (descInput) descInput.addEventListener('input', function() {
      // ✅ إصلاح: تطبيق الحد الأقصى + تحديث العداد
      if (this.value.length > Tico.const.MAX_DESC) {
        this.value = this.value.substring(0, Tico.const.MAX_DESC);
      }
      Tico.updateCharCount('#importProjectDesc', '#importProjectDescCount', Tico.const.MAX_DESC);
    });

    if (form) form.addEventListener('submit', async function(e) {
      e.preventDefault();

      if (!Tico.state.importFile || !Tico.state.importContent) {
        Tico.toast('error', 'يرجى اختيار ملف HTML');
        return;
      }

      var btn = document.getElementById('importProjectSubmitBtn');
      var name = nameInput.value.trim() || Tico.state.importFile.name.replace(/\.[^.]+$/, '');
      var desc = descInput ? descInput.value.trim() : '';

      if (name.length < 2) { Tico.toast('error', 'الاسم قصير'); return; }
      if (name.length > Tico.const.MAX_NAME) {
        Tico.toast('error', 'الاسم يجب ألا يتجاوز ' + Tico.formatNumber(Tico.const.MAX_NAME) + ' حرفاً');
        return;
      }
      if (desc.length > Tico.const.MAX_DESC) {
        Tico.toast('error', 'الوصف يجب ألا يتجاوز ' + Tico.formatNumber(Tico.const.MAX_DESC) + ' حرفاً');
        return;
      }

      var lim = Tico.const.PLAN_LIMITS[Tico.state.plan].maxProjects;
      if (lim !== -1 && Tico.state.projects.length >= lim) {
        Tico.toast('error', 'وصلت للحد الأقصى');
        return;
      }

      Tico.setBtnLoading(btn, 'جاري الاستيراد...');

      var parts = extractHtmlParts(Tico.state.importContent);
      var fileName = Tico.state.importFile.name;
      // ✅ استخدام الوصف المُدخل من المستخدم
      var finalDesc = desc; // الوصف كما كتبه المستخدم (بدون نص تلقائي) — علامة الاستيراد صارت حقلاً مستقلاً
      var importExt = (fileName.split('.').pop() || 'html').toLowerCase();

      try {
        var createData = await Tico.api('create-project', {
          method: 'POST',
          body: {
            project_name: name,
            project_description: finalDesc,
            source: 'import',
            source_ext: importExt
          }
        });
        if (!createData || !createData.project) throw new Error('فشل الإنشاء');

        var id = createData.project.project_identifier;
        var files = [
          { name: 'index.html', content: parts.html },
          { name: 'style.css', content: parts.css },
          { name: 'script.js', content: parts.js }
        ];

        for (var i = 0; i < files.length; i++) {
          await Tico.api('save-file', {
            method: 'POST',
            body: {
              project_identifier: id,
              file_name: files[i].name,
              file_content: files[i].content
            }
          });
        }

        Tico.toast('success', 'تم الاستيراد!');
        Tico.modal.close('importProjectModal');
        setTimeout(function() {
          window.location.href = '/editor?project=' + encodeURIComponent(id);
        }, 400);
      } catch(err) {
        Tico.toast('error', err.message || 'فشل');
        Tico.resetBtn(btn);
      }
    });
  }

  function initFilters() {
    var search = document.getElementById('projectSearch');
    if (search) {
      var timer;
      search.addEventListener('input', function() {
        clearTimeout(timer);
        var v = this.value.trim();
        timer = setTimeout(function() {
          Tico.state.searchQuery = v;
          if (Tico.state.currentPage === 'projects') Tico.renderProjectsGrid();
        }, 250);
      });
    }

    initSortMenu();
  }

  /* ---------- قائمة الترتيب ---------- */
  var SORT_OPTIONS = [
    { id: 'newest', label: 'أحدث إنشاء', icon: 'calendar-plus' },
    { id: 'oldest', label: 'أقدم إنشاء', icon: 'calendar-minus' },
    { id: 'modified', label: 'آخر تعديل', icon: 'save' },
    { id: 'modified_old', label: 'أقدم تعديل', icon: 'history' },
    { id: 'opened', label: 'آخر فتح', icon: 'folder-open' },
    { id: 'opened_old', label: 'أقدم فتح', icon: 'folder-clock' },
    { id: 'name', label: 'الاسم (أ - ي)', icon: 'arrow-down-a-z' }
  ];

  function initSortMenu() {
    var btn = document.getElementById('projectSortBtn');
    var menu = document.getElementById('projectSortMenu');
    var label = document.getElementById('projectSortLabel');
    if (!btn || !menu) return;

    try {
      var saved = localStorage.getItem('tico_projects_sort');
      if (saved && SORT_OPTIONS.some(function(o) { return o.id === saved; })) Tico.state.sortOrder = saved;
    } catch (e) {}

    function paint() {
      var cur = SORT_OPTIONS.filter(function(o) { return o.id === Tico.state.sortOrder; })[0] || SORT_OPTIONS[0];
      if (label) label.textContent = cur.label;
      menu.innerHTML = SORT_OPTIONS.map(function(o) {
        var on = o.id === Tico.state.sortOrder;
        return '<button type="button" class="sort-option' + (on ? ' active' : '') + '" role="menuitemradio" aria-checked="' + on + '" data-sort-id="' + o.id + '">' +
          '<i data-lucide="' + o.icon + '"></i><span>' + o.label + '</span>' + (on ? '<i data-lucide="check" class="sort-check"></i>' : '') + '</button>';
      }).join('');
      Tico.refreshIcons();
    }
    function close() { menu.classList.remove('open'); btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
    paint();

    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      var open = !menu.classList.contains('open');
      if (open) { menu.classList.add('open'); btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); }
      else close();
    });
    menu.addEventListener('click', function(e) {
      var o = e.target.closest('[data-sort-id]');
      if (!o) return;
      Tico.state.sortOrder = o.getAttribute('data-sort-id');
      try { localStorage.setItem('tico_projects_sort', Tico.state.sortOrder); } catch (err) {}
      paint(); close();
      if (Tico.state.currentPage === 'projects') Tico.renderProjectsGrid();
    });
    document.addEventListener('click', close);
    document.addEventListener('keydown', function(e) { if (e.key === 'Escape') close(); });
  }

  function initActionButtons() {
    document.addEventListener('click', function(e) {
      var action = e.target.closest('[data-action]');
      if (!action) return;
      var act = action.getAttribute('data-action');

      if (act === 'new-project') {
        e.preventDefault();
        Tico.openCreateProjectModal();
      } else if (act === 'import-project') {
        e.preventDefault();
        Tico.openImportProjectModal();
      }
    });
  }

  document.addEventListener('click', function(e) {
    if (!e.target.closest('[data-project-menu]') && !e.target.closest('[data-project-menu-dropdown]')) {
      Tico.closeAllProjectMenus();
    }
  });

  Tico.projectsInit = function() {
    initCreateProject();
    initEditProject();
    initDeleteProject();
    initImportProject();
    initFilters();
    initActionButtons();
    console.log('[Tico] 06-projects loaded');
  };
})();