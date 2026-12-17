/**
 * 11-notifications.js — Notifications badge + list + popup queue
 * Uses /api/user-notifications (not admin-notifications)
 */
(function(){
  'use strict';

  Tico.refreshNotifBadge = async function() {
    if (Tico.state.notifCheckInFlight) return;
    Tico.state.notifCheckInFlight = true;
    try {
      var data = await Tico.api('user-notifications?limit=1');
      var count = parseInt(data.unread_count || 0, 10);
      var badge = document.getElementById('notifBadge');
      if (badge) {
        if (count > 0) {
          badge.textContent = count > 99 ? '99+' : String(count);
          badge.classList.add('show');
        } else {
          badge.classList.remove('show');
        }
      }
    } catch (e) {
      // silent
    } finally {
      Tico.state.notifCheckInFlight = false;
    }
  };

  Tico.loadNotificationsList = async function() {
    var body = document.getElementById('notificationsBody');
    if (!body) return;

    body.innerHTML = '<div class="loading-block"><div class="spinner"></div></div>';

    try {
      var data = await Tico.api('user-notifications?limit=50');
      var list = (data && data.notifications) || [];
      var unreadCount = (data && data.unread_count) || 0;

      if (list.length === 0) {
        body.innerHTML =
          '<div class="notif-empty">' +
            '<div class="notif-empty-icon"><i data-lucide="bell-off"></i></div>' +
            '<h3>لا توجد إشعارات</h3>' +
            '<p>ستظهر هنا الإشعارات والرسائل التي تصلك من فريق تيكو كود.</p>' +
          '</div>';
        Tico.refreshIcons();
        return;
      }

      var iconMap = {
        bell: 'bell', info: 'info', 'alert-triangle': 'alert-triangle',
        gift: 'gift', megaphone: 'megaphone', 'shield-check': 'shield-check',
        heart: 'heart', 'message-square': 'message-square'
      };

      var headerHtml = '';
      if (unreadCount > 0) {
        headerHtml =
          '<div class="notif-list-header">' +
            '<span class="notif-list-count">' + unreadCount + ' إشعار غير مقروء</span>' +
            '<button type="button" class="notif-mark-all-btn" id="markAllReadBtn">' +
              '<i data-lucide="check-check"></i> تعليم الكل كمقروء' +
            '</button>' +
          '</div>';
      }

      var itemsHtml = list.map(function(n) {
        var unread = parseInt(n.is_read || 0, 10) === 0;
        var icon = iconMap[n.icon] || 'bell';
        var ago = Tico.formatRelative(n.created_at);

        var actionBtn = '';
        if (n.action_url && n.action_label) {
          actionBtn = '<a href="' + Tico.escapeHtml(n.action_url) + '" target="_blank" rel="noopener" class="notif-action-btn">' + Tico.escapeHtml(n.action_label) + '</a>';
        }

        return '<div class="notif-card' + (unread ? ' unread' : '') + '" data-notif-id="' + n.id + '">' +
          (unread ? '<span class="notif-dot"></span>' : '') +
          '<div class="notif-card-head">' +
            '<span class="notif-card-icon"><i data-lucide="' + icon + '"></i></span>' +
            '<div class="notif-card-info">' +
              '<div class="notif-card-title">' + Tico.escapeHtml(n.title || '') + '</div>' +
              '<div class="notif-card-time"><i data-lucide="clock"></i> ' + ago + '</div>' +
            '</div>' +
            '<button type="button" class="notif-dismiss-btn" data-dismiss-id="' + n.id + '" title="حذف">' +
              '<i data-lucide="x"></i>' +
            '</button>' +
          '</div>' +
          '<div class="notif-card-body">' + Tico.escapeHtml(n.body || '').replace(/\n/g, '<br>') + '</div>' +
          (actionBtn ? '<div class="notif-card-footer">' + actionBtn + '</div>' : '') +
        '</div>';
      }).join('');

      body.innerHTML = headerHtml + '<div class="notif-list">' + itemsHtml + '</div>';
      Tico.refreshIcons();

      // Mark all read
      var markAllBtn = document.getElementById('markAllReadBtn');
      if (markAllBtn) {
        markAllBtn.addEventListener('click', async function() {
          try {
            await Tico.api('user-notifications', {
              method: 'POST',
              body: { action: 'mark_all_read' }
            });
            Tico.toast('success', 'تم تعليم الجميع كمقروء');
            Tico.loadNotificationsList();
            Tico.refreshNotifBadge();
          } catch (e) {
            Tico.toast('error', 'فشل التحديث');
          }
        });
      }

      // Dismiss buttons
      body.querySelectorAll('[data-dismiss-id]').forEach(function(btn) {
        btn.addEventListener('click', async function(e) {
          e.stopPropagation();
          var id = parseInt(this.getAttribute('data-dismiss-id'), 10);
          try {
            await Tico.api('user-notifications', {
              method: 'POST',
              body: { action: 'dismiss', id: id }
            });
            Tico.loadNotificationsList();
            Tico.refreshNotifBadge();
          } catch (e) {
            Tico.toast('error', 'فشل الحذف');
          }
        });
      });

      // Mark single read on click
      body.querySelectorAll('.notif-card.unread').forEach(function(card) {
        card.addEventListener('click', async function(e) {
          if (e.target.closest('[data-dismiss-id]') || e.target.closest('.notif-action-btn')) return;
          var id = parseInt(this.getAttribute('data-notif-id'), 10);
          if (!id) return;
          try {
            await Tico.api('user-notifications', {
              method: 'POST',
              body: { action: 'mark_read', id: id }
            });
            this.classList.remove('unread');
            var dot = this.querySelector('.notif-dot');
            if (dot) dot.remove();
            Tico.refreshNotifBadge();
          } catch (e) {}
        });
      });

    } catch(e) {
      body.innerHTML =
        '<div class="notif-empty error">' +
          '<div class="notif-empty-icon"><i data-lucide="wifi-off"></i></div>' +
          '<h3>تعذر تحميل الإشعارات</h3>' +
          '<p>تحقق من اتصالك بالإنترنت ثم حاول مجدداً.</p>' +
          '<button type="button" class="btn btn-ghost btn-sm" id="retryNotifsBtn">' +
            '<i data-lucide="refresh-cw"></i> إعادة المحاولة' +
          '</button>' +
        '</div>';
      Tico.refreshIcons();

      var retryBtn = document.getElementById('retryNotifsBtn');
      if (retryBtn) retryBtn.addEventListener('click', Tico.loadNotificationsList);
    }
  };

  Tico.loadPopupNotifications = async function() {
    if (Tico.state.popupProcessing) return;
    try {
      var data = await Tico.api('user-notifications?popup=1');
      if (!data || !Array.isArray(data.notifications) || data.notifications.length === 0) return;

      // Filter only delivered=0
      var filtered = data.notifications.filter(function(n) {
        return parseInt(n.is_delivered || 0, 10) === 0;
      });
      if (filtered.length === 0) return;

      Tico.state.popupQueue = filtered;
      showNextPopup();
    } catch(e) {}
  };

  function showNextPopup() {
    if (Tico.state.popupQueue.length === 0) {
      Tico.state.popupProcessing = false;
      return;
    }
    Tico.state.popupProcessing = true;
    var n = Tico.state.popupQueue[0];
    var overlay = document.getElementById('popupOverlay');
    if (!overlay) { Tico.state.popupProcessing = false; return; }

    var iconEl = document.getElementById('popupIcon');
    if (iconEl) iconEl.innerHTML = '<i data-lucide="' + (n.icon || 'bell') + '"></i>';

    var titleEl = document.getElementById('popupTitle');
    if (titleEl) titleEl.textContent = n.title || '';

    var bodyEl = document.getElementById('popupBody');
    if (bodyEl) bodyEl.innerHTML = Tico.escapeHtml(n.body || '').replace(/\n/g, '<br>');

    var actionBtn = document.getElementById('popupActionBtn');
    var actionText = document.getElementById('popupActionText');
    if (n.action_label && n.action_url) {
      if (actionBtn) {
        actionBtn.href = n.action_url;
        actionBtn.style.display = 'inline-flex';
      }
      if (actionText) actionText.textContent = n.action_label;
    } else if (actionBtn) {
      actionBtn.style.display = 'none';
    }

    var queueInfo = document.getElementById('popupQueueInfo');
    if (queueInfo) {
      if (Tico.state.popupQueue.length > 1) {
        queueInfo.textContent = 'لديك ' + (Tico.state.popupQueue.length - 1) + ' إشعار آخر';
        queueInfo.style.display = 'block';
      } else {
        queueInfo.style.display = 'none';
      }
    }

    overlay.classList.add('show');
    document.body.classList.add('modal-open');
    Tico.refreshIcons();

    var confirmBtn = document.getElementById('popupConfirmBtn');
    if (confirmBtn) {
      var newBtn = confirmBtn.cloneNode(true);
      confirmBtn.parentNode.replaceChild(newBtn, confirmBtn);
      newBtn.addEventListener('click', function() { Tico.popupAck(); });
    }
  }

  Tico.popupAck = async function() {
    var n = Tico.state.popupQueue[0];
    if (!n) {
      Tico.popupClose();
      return;
    }

    Tico.state.popupQueue.shift();
    var overlay = document.getElementById('popupOverlay');
    if (overlay) overlay.classList.remove('show');
    if (!document.querySelector('.modal.show')) {
      document.body.classList.remove('modal-open');
    }

    try {
      await Tico.api('user-notifications', {
        method: 'POST',
        body: { action: 'mark_popup_shown', id: n.id }
      });
    } catch(e) {}

    Tico.refreshNotifBadge();

    setTimeout(function() {
      if (Tico.state.popupQueue.length > 0) {
        showNextPopup();
      } else {
        Tico.state.popupProcessing = false;
      }
    }, 300);
  };

  Tico.notificationsInit = function() {
    var btn = document.getElementById('notifBtn');
    if (btn) btn.addEventListener('click', function() {
      Tico.modal.open('notificationsModal');
      Tico.loadNotificationsList();
    });
    console.log('[Tico] 11-notifications loaded');
  };

  Tico.notificationsStart = function() {
    Tico.refreshNotifBadge();

    if (Tico.state.notifPollTimer) clearInterval(Tico.state.notifPollTimer);
    Tico.state.notifPollTimer = setInterval(function() {
      if (!document.hidden) Tico.refreshNotifBadge();
    }, 45000);

    setTimeout(function() { Tico.loadPopupNotifications(); }, 1500);

    document.addEventListener('visibilitychange', function() {
      if (!document.hidden) setTimeout(function() { Tico.loadPopupNotifications(); }, 800);
    });
  };
})();