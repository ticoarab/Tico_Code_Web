/**
 * 11-points.js — نقاط البناء + نافذة التفاصيل
 * - Free: +5 كل أسبوع، سقف 15
 * - Pro: +20 كل أسبوع، سقف 60
 * - Business: بدون نظام نقاط (بناء غير محدود ضمن الاستخدام العادل)
 * - spend() يعيد spend_id، و refund(spend_id) يسترد تلك العملية فقط (مرة واحدة)
 */
(function(){
  'use strict';

  var REASON_LABELS = {
    starting_grant: 'نقاط البداية',
    weekly_grant: 'نقاط الأسبوع',
    business_apk: 'بناء APK',
    business_exe: 'بناء EXE',
    spend_apk: 'بناء APK',
    spend_exe: 'بناء EXE',
    refund_spend: 'استرداد نقاط',
    pro_upgrade_bonus: 'مكافأة الترقية إلى Pro',
    plan_downgrade: 'انتهاء مزايا Pro',
    admin_grant: 'منحة من الإدارة',
    admin_deduct: 'خصم من الإدارة'
  };

  function pointsLabel(x) {
    x = parseInt(x, 10) || 0;
    return x + (x === 1 ? ' نقطة' : ' نقاط');
  }

  TicoEditor.points = {
    balance: {
      gold: 0,
      max_gold: 15,
      weekly_gold: 5,
      starting_gold: 5
    },
    costs: { apk: 1, exe: 2, html: 0 },
    plan: 'free',
    dailyLimit: null,
    loaded: false,
    loading: false,
    log: [],

    /* ===================== LOAD ===================== */
    async load() {
      if (this.loading) return;
      this.loading = true;
      try {
        var data = await TicoEditor.api('points/balance');
        if (data && data.balance) {
          var oldGold = this.balance.gold;
          this.balance = {
            gold: parseInt(data.balance.gold, 10) || 0,
            max_gold: parseInt(data.balance.max_gold, 10) || 15,
            weekly_gold: parseInt(data.balance.weekly_gold, 10) || 5,
            starting_gold: parseInt(data.balance.starting_gold, 10) || 5
          };
          if (data.costs) {
            this.costs = {
              apk: parseInt(data.costs.apk, 10) || 0,
              exe: parseInt(data.costs.exe, 10) || 0,
              html: parseInt(data.costs.html, 10) || 0
            };
          }
          this.dailyLimit = data.fair_use_daily_limit || null;
          if (data.plan) {
            this.plan = String(data.plan).toLowerCase();
            if (TicoEditor.state) TicoEditor.state.plan = this.plan;
          }
          this.loaded = true;
          this.updateUI();
          if (oldGold !== this.balance.gold) this.pulseBadge();
          if (TicoEditor.exportMod && TicoEditor.exportMod.updateOptionCosts) TicoEditor.exportMod.updateOptionCosts();
          if (this.isModalOpen()) this.renderModal();
        }
      } catch (e) {
        console.warn('[Points] Load failed:', e && e.message);
      } finally {
        this.loading = false;
      }
    },

    getUserPlan() {
      if (this.loaded && this.plan) return this.plan;
      var statePlan = TicoEditor.state && TicoEditor.state.plan;
      if (statePlan && statePlan !== 'free') return String(statePlan).toLowerCase();
      var user = TicoEditor.state && TicoEditor.state.user;
      if (user && user.plan) return String(user.plan).toLowerCase();
      return this.plan || 'free';
    },

    isPaidPlan() {
      var p = this.getUserPlan();
      return p === 'pro' || p === 'business';
    },

    /** Business فقط: بدون نظام نقاط */
    isUnlimited() {
      return this.getUserPlan() === 'business';
    },

    /** الباقة التي نقترحها عند نفاد النقاط */
    getUpgradeTarget() {
      var p = this.getUserPlan();
      if (p === 'free') return { plan: 'pro', label: 'الترقية إلى Pro', hint: '20 نقطة كل أسبوع، وتجمع حتى 60 نقطة' };
      if (p === 'pro') return { plan: 'business', label: 'الترقية إلى Business', hint: 'بناء بدون نقاط للفرق والاستخدام الكبير' };
      return null;
    },

    pulseBadge() {
      var badge = document.getElementById('pointsBadge');
      if (!badge) return;
      badge.classList.remove('updating');
      void badge.offsetWidth;
      badge.classList.add('updating');
      setTimeout(function(){ badge.classList.remove('updating'); }, 700);
    },

    /* ===================== BADGE ===================== */
    updateUI() {
      var goldEl = document.getElementById('goldCount');
      var goldMaxEl = document.getElementById('goldMax');
      var badge = document.getElementById('pointsBadge');
      var unlimited = this.isUnlimited();

      if (goldEl) goldEl.textContent = unlimited ? '∞' : String(this.balance.gold);
      if (goldMaxEl) goldMaxEl.textContent = unlimited ? '' : '/' + this.balance.max_gold;
      if (badge) {
        badge.classList.toggle('unlimited', unlimited);
        badge.setAttribute('title', 'نقاط البناء — اضغط لعرض التفاصيل');
      }
    },

    canAfford(amount) {
      if (this.isUnlimited()) return true;
      return this.balance.gold >= amount;
    },

    getCost(buildType) {
      if (this.isUnlimited()) return 0;
      var t = String(buildType || '').toLowerCase();
      if (t === 'apk') return this.costs.apk;
      if (t === 'exe') return this.costs.exe;
      return 0;
    },

    /** التكلفة الأساسية بغض النظر عن الخطة (لعرضها بجانب الخيارات) */
    getBaseCost(buildType) {
      var t = String(buildType || '').toLowerCase();
      if (t === 'apk') return this.costs.apk;
      if (t === 'exe') return this.costs.exe;
      return 0;
    },

    /* ===================== SPEND / REFUND ===================== */
    async spend(amount, reason, extra) {
      extra = extra || {};
      try {
        var data = await TicoEditor.api('points/spend', {
          method: 'POST',
          body: Object.assign({ amount: amount, reason: reason }, extra)
        });
        if (data && data.success) {
          if (!data.no_op) {
            this.balance.gold = data.new_balance;
            this.updateUI();
            this.pulseBadge();
          }
          return {
            success: true,
            new_balance: data.new_balance,
            delta: data.delta,
            no_op: !!data.no_op,
            spend_id: data.spend_id || null
          };
        }
        return { success: false, reason: 'api_error' };
      } catch (e) {
        console.warn('[Points] spend failed:', e);
        var reasonCode = 'unknown_error';
        if (e && e.data && e.data.code) reasonCode = e.data.code;
        else if (e && e.status) reasonCode = 'api_error';
        else reasonCode = 'network_error';
        return {
          success: false,
          reason: reasonCode,
          current: e && e.data ? e.data.current : null,
          required: e && e.data && e.data.required != null ? e.data.required : amount,
          message: e && e.data && e.data.message ? e.data.message : ((e && e.message) || 'خطأ غير معروف')
        };
      }
    },

    async refund(spendId, details) {
      if (!spendId) return { success: false, reason: 'no_spend_id' };
      try {
        var data = await TicoEditor.api('points/refund', {
          method: 'POST',
          body: { spend_id: spendId, details: details || null }
        });
        if (data && data.success) {
          this.balance.gold = data.new_balance;
          this.updateUI();
          this.pulseBadge();
          return { success: true, new_balance: data.new_balance, delta: data.delta, already_refunded: !!data.already_refunded };
        }
        return { success: false };
      } catch (e) {
        console.warn('[Points] refund failed:', e);
        return { success: false };
      }
    },

    /** استرداد أثناء إغلاق الصفحة (sendBeacon) */
    refundBeacon(spendId) {
      if (!spendId) return;
      try {
        var blob = new Blob([JSON.stringify({ spend_id: spendId, details: 'page_closed' })], { type: 'application/json' });
        navigator.sendBeacon(TicoEditor.const.API_PHP_BASE + 'points/refund', blob);
      } catch (e) {}
    },

    refresh() { return this.load(); },

    /* ===================== MODAL ===================== */
    isModalOpen() {
      var m = document.getElementById('pointsModal');
      return !!(m && m.classList.contains('open'));
    },

    nextRefillDate() {
      var now = new Date();
      var d = now.getUTCDay(); // 0 = Sunday
      var add = (7 - d) % 7;
      if (add === 0) add = 7;
      return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, 0, 0, 0));
    },

    async openModal() {
      this.renderModal();
      TicoEditor.modal.open('pointsModal');
      await this.load();
      try {
        var res = await TicoEditor.api('points/log?limit=5');
        this.log = (res && res.log) || [];
      } catch (e) { this.log = []; }
      if (this.isModalOpen()) this.renderModal();
    },

    closeModal() {
      TicoEditor.modal.close('pointsModal');
    },

    renderModal() {
      var body = document.getElementById('pointsModalBody');
      if (!body) return;
      var esc = TicoEditor.escapeHtml;
      var unlimited = this.isUnlimited();
      var plan = this.getUserPlan();
      var planLabel = plan === 'pro' ? 'Pro' : (plan === 'business' ? 'Business' : 'Free');
      var b = this.balance;
      var pct = b.max_gold > 0 ? Math.min(100, Math.round((b.gold / b.max_gold) * 100)) : 0;
      var refill = this.nextRefillDate();
      var daysLeft = Math.max(1, Math.ceil((refill.getTime() - Date.now()) / 86400000));
      var html = '';

      // ----- الرصيد -----
      html += '<div class="pm-hero' + (unlimited ? ' paid' : '') + '">';
      html += '  <div class="pm-hero-top">';
      html += '    <span class="pm-plan-badge ' + esc(plan) + '">' + esc(planLabel) + '</span>';
      html += '    <button type="button" class="pm-refresh" id="pmRefreshBtn" title="تحديث الرصيد" aria-label="تحديث الرصيد"><i data-lucide="refresh-cw"></i></button>';
      html += '  </div>';
      if (unlimited) {
        html += '  <div class="pm-balance"><span class="pm-balance-num">∞</span></div>';
        html += '  <div class="pm-balance-label">خطتك لا تستخدم نقاطاً. ابنِ تطبيقاتك بحرية ضمن الاستخدام العادل.</div>';
      } else {
        html += '  <div class="pm-balance"><span class="pm-balance-num">' + b.gold + '</span><span class="pm-balance-max">/ ' + b.max_gold + '</span></div>';
        html += '  <div class="pm-bar"><div class="pm-bar-fill" style="width:' + pct + '%"></div></div>';
        html += '  <div class="pm-balance-label">رصيدك الحالي من نقاط البناء</div>';
      }
      html += '</div>';

      // ----- ما هي النقاط -----
      html += '<div class="pm-section">';
      html += '  <h4><i data-lucide="info"></i> ما هي نقاط البناء؟</h4>';
      if (unlimited) {
        html += '  <p>في خطة Business لا تحتاج إلى نقاط. تصدير HTML وملفات المشروع مجاني في كل الخطط.</p>';
      } else {
        html += '  <p>نستخدم النقاط عند بناء تطبيق APK (وEXE لاحقاً). تصدير HTML وملفات المشروع مجاني دائماً.</p>';
      }
      html += '</div>';

      // ----- التكاليف -----
      html += '<div class="pm-section">';
      html += '  <h4><i data-lucide="coins"></i> كم تكلف كل عملية؟</h4>';
      html += '  <div class="pm-costs">';
      html += '    <div class="pm-cost-row"><span><i data-lucide="smartphone"></i> بناء APK</span><b>' + (unlimited ? 'بدون نقاط' : pointsLabel(this.costs.apk)) + '</b></div>';
      html += '    <div class="pm-cost-row disabled"><span><i data-lucide="monitor"></i> بناء EXE <em>قريباً</em></span><b>' + (unlimited ? 'بدون نقاط' : pointsLabel(this.costs.exe)) + '</b></div>';
      html += '    <div class="pm-cost-row"><span><i data-lucide="file-code-2"></i> تصدير HTML</span><b class="free">مجاني</b></div>';
      html += '    <div class="pm-cost-row"><span><i data-lucide="folder-archive"></i> ملفات المشروع (منفصلة أو ZIP)</span><b class="free">مجاني</b></div>';
      html += '  </div>';
      html += '</div>';

      // ----- كيف تتجدد -----
      html += '<div class="pm-section">';
      html += '  <h4><i data-lucide="repeat"></i> ' + (unlimited ? 'الاستخدام العادل' : 'كيف تتجدد النقاط؟') + '</h4>';
      html += '  <ul class="pm-list">';
      if (unlimited) {
        html += '    <li>لا يوجد حد لعدد المشاريع.</li>';
        html += '    <li>نحمي الخادم بحد يومي لعمليات البناء' + (this.dailyLimit ? ' (حالياً ' + this.dailyLimit + ' عملية في اليوم)' : '') + '، وهو يكفي الاستخدام المعتاد.</li>';
        html += '    <li>إذا احتجت أكثر من ذلك، تواصل معنا ونرفع الحد.</li>';
      } else {
        html += '    <li>تبدأ حسابك بـ <b>' + b.starting_gold + '</b> نقاط.</li>';
        html += '    <li>نضيف لك <b>' + b.weekly_gold + '</b> نقطة كل يوم أحد (بتوقيت UTC).</li>';
        html += '    <li>أقصى رصيد تجمعه هو <b>' + b.max_gold + '</b> نقطة. عند بلوغه لا نضيف المزيد.</li>';
        html += '    <li>التجديد القادم: <b>' + esc(TicoEditor.formatDate(refill)) + '</b> (بعد ' + daysLeft + ' يوم).</li>';
      }
      html += '  </ul>';
      html += '</div>';

      // ----- السياسة -----
      html += '<div class="pm-section pm-policy">';
      html += '  <h4><i data-lucide="shield-check"></i> الخصم والاسترداد</h4>';
      html += '  <ul class="pm-list">';
      if (!unlimited) html += '    <li>تُخصم النقاط فعلاً عند بدء البناء، وبعد أن توافق في نافذة التأكيد.</li>';
      html += '    <li>إذا فشل البناء أو ألغيته قبل أن ينتهي، <b>تعود النقاط إلى رصيدك تلقائياً</b>.</li>';
      html += '    <li>تجد كل العمليات في السجل أدناه.</li>';
      html += '  </ul>';
      html += '</div>';

      // ----- آخر العمليات -----
      html += '<div class="pm-section">';
      html += '  <h4><i data-lucide="history"></i> آخر العمليات</h4>';
      if (this.log && this.log.length) {
        html += '  <div class="pm-log">';
        for (var i = 0; i < this.log.length; i++) {
          var it = this.log[i];
          var delta = parseInt(it.delta, 10) || 0;
          var when = TicoEditor.parseServerDate(it.created_at);
          html += '<div class="pm-log-row">';
          html += '<span class="pm-log-reason">' + esc(REASON_LABELS[it.reason] || it.reason || '') + '</span>';
          html += '<span class="pm-log-time">' + esc(when ? TicoEditor.formatRelative(when) : '') + '</span>';
          html += '<span class="pm-log-delta ' + (delta >= 0 ? 'plus' : 'minus') + '">' + (delta > 0 ? '+' : (delta < 0 ? '−' : '')) + Math.abs(delta) + '</span>';
          html += '</div>';
        }
        html += '  </div>';
      } else {
        html += '  <p class="pm-muted">لا توجد عمليات بعد.</p>';
      }
      html += '</div>';

      // ----- الترقية -----
      var target = this.getUpgradeTarget();
      html += '<div class="pm-actions">';
      if (target) {
        html += '<button type="button" class="btn btn-accent" id="pmUpgradeBtn"><i data-lucide="crown"></i><span>' + esc(target.label) + '</span></button>';
        html += '<p class="pm-muted center">' + esc(target.hint) + '</p>';
      } else {
        html += '<button type="button" class="btn btn-secondary" id="pmUpgradeBtn"><i data-lucide="credit-card"></i><span>إدارة الاشتراك</span></button>';
      }
      html += '</div>';

      body.innerHTML = html;
      TicoEditor.refreshIcons();

      var refreshBtn = document.getElementById('pmRefreshBtn');
      if (refreshBtn) refreshBtn.addEventListener('click', function(){
        TicoEditor.points.load();
        TicoEditor.toast('تم تحديث الرصيد', 'success', 1400);
      });
      var upBtn = document.getElementById('pmUpgradeBtn');
      if (upBtn) upBtn.addEventListener('click', function(){
        window.open(TicoEditor.const.SUBSCRIPTION_URL, '_blank', 'noopener');
      });
    },

    init() {
      var self = this;
      var badge = document.getElementById('pointsBadge');
      var closeBtn = document.getElementById('pointsModalClose');
      if (badge) badge.addEventListener('click', function(){ self.openModal(); });
      if (closeBtn) closeBtn.addEventListener('click', function(){ self.closeModal(); });
    }
  };

  function initPoints() {
    TicoEditor.points.init();
    setTimeout(function(){ TicoEditor.points.load(); }, 600);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPoints);
  } else {
    initPoints();
  }

  document.addEventListener('visibilitychange', function(){
    if (!document.hidden && TicoEditor.points) TicoEditor.points.load();
  });

  console.log('[TicoEditor] 11-points loaded');
})();