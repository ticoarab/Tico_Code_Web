/**
 * 08-subscription.js — صفحة الاشتراك
 *
 * نظام الخطط:
 *  - Free: 5 نقاط كل أسبوع، سقف 15
 *  - Pro: 20 نقطة كل أسبوع، سقف 60
 *  - Business: بدون نظام نقاط (بناء غير محدود ضمن الاستخدام العادل)
 *
 * الصفحة تعرض: الخطة، الرصيد (مع زر تحديث)، المزايا، تكلفة كل عملية، كيف تعمل النقاط،
 * سياسة الخصم والاسترداد، آخر العمليات، مقارنة الخطط، وسجل المدفوعات.
 */
(function(){
  'use strict';

  var REASON_LABELS = {
    starting_grant: 'نقاط البداية',
    weekly_grant: 'نقاط الأسبوع',
    spend_apk: 'بناء APK',
    spend_exe: 'بناء EXE',
    business_apk: 'بناء APK',
    business_exe: 'بناء EXE',
    refund_spend: 'إرجاع نقاط',
    pro_upgrade_bonus: 'مكافأة الترقية إلى Pro',
    plan_downgrade: 'انتهاء مزايا Pro',
    admin_grant: 'منحة من الإدارة',
    admin_deduct: 'خصم من الإدارة'
  };

  var PLAN_RULES = {
    free: { weekly: 5, max: 15 },
    pro: { weekly: 20, max: 60 },
    business: { weekly: 0, max: 0 }
  };

  function esc(s){ return Tico.escapeHtml(s); }

  function nextSunday() {
    var now = new Date();
    var add = (7 - now.getUTCDay()) % 7;
    if (add === 0) add = 7;
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + add, 0, 0, 0));
  }

  function parseServerDate(str) {
    if (!str) return null;
    var s = String(str).trim();
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) s = s.replace(' ', 'T') + 'Z';
    var d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  /* ============================================================
     Load
     ============================================================ */
  Tico.loadSubscriptionPage = async function() {
    var container = document.getElementById('subscriptionContainer');
    if (!container) return;

    container.innerHTML =
      '<div class="sub-loading"><div class="spinner"></div><span>جاري تحميل بيانات الاشتراك...</span></div>';

    var sub = Tico.state.subscription;
    var payments = [];
    var limits = null;
    var points = { balance: { gold: 0, max_gold: 15, weekly_gold: 5 }, costs: { apk: 1, exe: 2, html: 0 }, unlimited: false, daily: null, plan: null };
    var log = [];

    try {
      var results = await Promise.allSettled([
        Tico.api('subscriptions/current'),
        Tico.api('points/balance'),
        Tico.api('points/log?limit=8')
      ]);

      if (results[0].status === 'fulfilled' && results[0].value && results[0].value.subscription) {
        sub = results[0].value.subscription;
        limits = results[0].value.limits || null;
        payments = results[0].value.payments || [];
        Tico.state.subscription = sub;
        Tico.state.payments = payments;
      }
      if (results[1].status === 'fulfilled' && results[1].value && results[1].value.balance) {
        var v = results[1].value;
        points.balance = v.balance;
        if (v.costs) points.costs = v.costs;
        points.unlimited = !!v.unlimited;
        points.daily = v.fair_use_daily_limit || null;
        points.plan = v.plan || null;
      }
      if (results[2].status === 'fulfilled' && results[2].value) {
        log = results[2].value.log || [];
      }
    } catch (e) {
      console.error('loadSubscription:', e);
    }

    Tico.state.points = {
      gold: parseInt(points.balance.gold, 10) || 0,
      max: parseInt(points.balance.max_gold, 10) || 15
    };

    var plan = String((sub && sub.effective_plan) || points.plan || Tico.state.plan || 'free').toLowerCase();
    if (!PLAN_RULES[plan]) plan = 'free';
    try {
      document.documentElement.setAttribute('data-plan', plan);
      localStorage.setItem('tico_cached_plan', plan);
    } catch(e) {}

    render(container, { sub: sub, limits: limits, payments: payments, points: points, log: log, plan: plan });
  };

  /* ============================================================
     Confetti (celebration)
     ============================================================ */
  function launchConfetti(colors) {
    if (!colors || !colors.length) return;
    var canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:99999;';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    var particles = [];
    for (var i = 0; i < 120; i++) {
      particles.push({
        x: canvas.width / 2 + (Math.random() - 0.5) * 200, y: canvas.height / 3,
        vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 12 - 4,
        size: Math.random() * 8 + 4, color: colors[Math.floor(Math.random() * colors.length)],
        rotation: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.3, life: 1, gravity: 0.4
      });
    }
    function animate() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      var alive = 0;
      particles.forEach(function(p) {
        if (p.life <= 0) return;
        alive++;
        p.vy += p.gravity; p.x += p.vx; p.y += p.vy; p.rotation += p.vr; p.life -= 0.008;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        ctx.restore();
      });
      if (alive > 0) requestAnimationFrame(animate);
      else if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }
    animate();
    setTimeout(function(){ if (canvas.parentNode) canvas.parentNode.removeChild(canvas); }, 4000);
  }

  function getPlanTheme(plan) {
    if (plan === 'pro') {
      return {
        main: '#1ed760', dark: '#17b854',
        gradient: 'linear-gradient(135deg, #1ed760, #17b854)',
        soft: 'linear-gradient(135deg, rgba(30,215,96,0.10), rgba(30,215,96,0.02))',
        icon: 'crown', title: 'خطة Pro',
        subtitle: 'نقاط أكثر وميزات احترافية',
        greeting: 'شكراً لاشتراكك في Pro. تحصل كل أسبوع على 20 نقطة بناء، وتجمع حتى 60 نقطة.',
        confetti: ['#1ed760', '#17b854', '#4dd4f0', '#ffb703', '#ffffff']
      };
    }
    if (plan === 'business') {
      return {
        main: '#8b5cf6', dark: '#7c3aed',
        gradient: 'linear-gradient(135deg, #8b5cf6, #7c3aed)',
        soft: 'linear-gradient(135deg, rgba(139,92,246,0.10), rgba(139,92,246,0.02))',
        icon: 'building-2', title: 'خطة Business',
        subtitle: 'للفرق والاستخدام الكبير',
        greeting: 'مرحباً بك في Business. لا يوجد نظام نقاط في خطتك، وتبني ضمن سياسة الاستخدام العادل.',
        confetti: ['#8b5cf6', '#7c3aed', '#a78bfa', '#ffb703', '#ffffff']
      };
    }
    return {
      main: '#00a8cc', dark: '#0082a0',
      gradient: 'linear-gradient(135deg, #00a8cc, #0082a0)',
      soft: 'linear-gradient(135deg, rgba(0,168,204,0.06), rgba(0,168,204,0.02))',
      icon: 'gift', title: 'الخطة المجانية',
      subtitle: 'ابدأ رحلتك مع تيكو كود',
      greeting: '',
      confetti: []
    };
  }

  /* ============================================================
     Render
     ============================================================ */
  function render(container, d) {
    var plan = d.plan;
    var sub = d.sub;
    var fmt = Tico.formatNumber;
    var theme = getPlanTheme(plan);
    var isPaid = plan === 'pro' || plan === 'business';
    var unlimited = plan === 'business';
    var status = String((sub && sub.status) || 'active').toLowerCase();
    var statusLabel = { active: 'نشطة', cancelled: 'ملغاة', expired: 'منتهية', pending: 'قيد الانتظار' }[status] || status;
    var rules = PLAN_RULES[plan];
    var bal = d.points.balance;
    var costs = d.points.costs;
    var gold = parseInt(bal.gold, 10) || 0;
    var maxGold = parseInt(bal.max_gold, 10) || rules.max || 15;
    var weekly = parseInt(bal.weekly_gold, 10) || rules.weekly || 5;
    var pct = maxGold > 0 ? Math.min(100, Math.round((gold / maxGold) * 100)) : 0;
    var refill = nextSunday();
    var daysLeft = Math.max(1, Math.ceil((refill.getTime() - Date.now()) / 86400000));

    var html = '';

    /* ---------- 1) الخطة ---------- */
    html += '<div class="s-plan-hero ' + plan + '" style="background:' + theme.soft + ';border-color:' + theme.main + '40;">';
    if (isPaid && status === 'active') html += '<div class="s-plan-ribbon" style="background:' + theme.gradient + ';"></div>';
    html += '<div class="s-plan-hero-head">';
    html += '  <span class="s-plan-hero-icon" style="background:' + theme.gradient + ';box-shadow:0 8px 20px ' + theme.main + '40;"><i data-lucide="' + theme.icon + '"></i></span>';
    html += '  <div class="s-plan-hero-body">';
    html += '    <div class="s-plan-hero-title">' + theme.title + '</div>';
    html += '    <div class="s-plan-hero-meta">';
    if (plan === 'free') {
      html += '<span>مجانية دائماً، ولا تحتاج بطاقة بنكية</span>';
    } else if (status === 'active' && sub && sub.next_payment_at) {
      html += '<span class="s-status-pill active">' + statusLabel + '</span>';
      html += '<span>التجديد: ' + Tico.formatDate(sub.next_payment_at) + '</span>';
      if (sub.billing) html += '<span>فوترة ' + (sub.billing === 'yearly' ? 'سنوية' : 'شهرية') + '</span>';
    } else if (status === 'cancelled') {
      html += '<span class="s-status-pill cancelled">' + statusLabel + '</span>';
      html += '<span>تنتهي في ' + (sub && sub.next_payment_at ? Tico.formatDate(sub.next_payment_at) : 'نهاية الفترة المدفوعة') + '</span>';
    } else if (status === 'expired') {
      html += '<span class="s-status-pill expired">' + statusLabel + '</span><span>انتهت الخطة</span>';
    } else {
      html += '<span class="s-status-pill ' + esc(status) + '">' + statusLabel + '</span>';
    }
    html += '    </div>';
    html += '  </div>';
    html += '</div>';

    if (isPaid && theme.greeting && status === 'active') {
      html += '<div class="s-greeting" style="border-color:' + theme.main + '33;border-right-color:' + theme.main + ';">' + theme.greeting + '</div>';
    }

    var features = planFeatures(plan, fmt);
    html += '<div class="s-plan-features">';
    features.forEach(function(f) {
      html += '<div class="s-plan-feature" style="border-color:' + theme.main + '25;">';
      html += '  <span class="s-plan-feature-icon" style="background:' + theme.main + '18;color:' + theme.dark + ';"><i data-lucide="' + f.icon + '"></i></span>';
      html += '  <span class="s-plan-feature-text">' + f.text + '</span>';
      html += '</div>';
    });
    html += '</div>';

    html += '<div class="s-plan-actions">';
    if (plan === 'free') {
      html += '<a href="/pricing?intent=upgrade&plan=pro" class="s-btn s-btn-primary" style="background:' + theme.gradient + ';"><i data-lucide="crown"></i> ترقية إلى Pro</a>';
      html += '<a href="/pricing" class="s-btn s-btn-ghost"><i data-lucide="columns-3"></i> قارن الخطط</a>';
    } else if (status === 'active') {
      if (plan === 'pro') html += '<a href="/contact?subject=business" class="s-btn s-btn-purple"><i data-lucide="building-2"></i> الترقية إلى Business</a>';
      html += '<button type="button" class="s-btn s-btn-danger" id="cancelSubBtn"><i data-lucide="x-circle"></i> إلغاء الاشتراك</button>';
    } else {
      html += '<a href="/pricing" class="s-btn s-btn-primary" style="background:' + theme.gradient + ';"><i data-lucide="rotate-ccw"></i> إعادة التفعيل</a>';
    }
    html += '</div>';
    html += '</div>';

    /* ---------- 2) نقاط البناء ---------- */
    html += '<div class="sp-card" id="pointsCard">';
    html += '  <div class="sp-card-head">';
    html += '    <span class="sp-card-icon"><i data-lucide="gem"></i></span>';
    html += '    <div class="sp-card-title"><h3>نقاط البناء</h3><p>' + (unlimited ? 'خطتك لا تستخدم نقاطاً' : 'رصيدك وتجديده الأسبوعي') + '</p></div>';
    html += '    <button type="button" class="sp-refresh" id="refreshPointsBtn" title="تحديث" aria-label="تحديث الرصيد"><i data-lucide="refresh-cw"></i></button>';
    html += '  </div>';

    if (unlimited) {
      html += '<div class="sp-unlimited"><i data-lucide="infinity"></i><div><strong>بناء بدون نقاط</strong><span>ابنِ APK و EXE بحرية ضمن سياسة الاستخدام العادل' + (d.points.daily ? ' (حتى ' + fmt(d.points.daily) + ' عملية في اليوم)' : '') + '.</span></div></div>';
    } else {
      var level = pct >= 100 ? 'full' : (pct >= 60 ? 'medium' : (pct >= 20 ? 'low' : 'normal'));
      html += '<div class="sp-balance">';
      html += '  <div class="sp-balance-row"><span class="sp-balance-value">' + fmt(gold) + '<small> / ' + fmt(maxGold) + '</small></span><span class="sp-balance-weekly"><i data-lucide="calendar-sync"></i> +' + fmt(weekly) + ' كل أحد</span></div>';
      html += '  <div class="sp-bar"><div class="sp-bar-fill ' + level + '" style="width:' + pct + '%"></div></div>';
      html += '  <p class="sp-balance-note">أقصى رصيد تجمعه <b>' + fmt(maxGold) + '</b> نقطة. التجديد القادم يوم <b>' + Tico.formatDate(refill) + '</b> (بعد ' + fmt(daysLeft) + ' يوم).</p>';
      html += '</div>';
      if (gold < (costs.apk || 1)) {
        html += '<div class="sp-cta"><p>' + (plan === 'free' ? 'نفدت نقاطك؟ في Pro تحصل على 20 نقطة كل أسبوع وتجمع حتى 60.' : 'نفدت نقاطك؟ خطة Business تبني بلا نقاط.') + '</p>';
        html += '<a href="' + (plan === 'free' ? '/pricing?intent=upgrade&plan=pro' : '/contact?subject=business') + '" class="s-btn s-btn-primary s-btn-sm"><i data-lucide="crown"></i> ' + (plan === 'free' ? 'الترقية إلى Pro' : 'الترقية إلى Business') + '</a></div>';
      }
    }
    html += '</div>';

    /* ---------- 3) التكاليف + 4) كيف تعمل ---------- */
    html += '<div class="sp-grid">';

    html += '<div class="sp-card">';
    html += '  <div class="sp-card-head"><span class="sp-card-icon"><i data-lucide="coins"></i></span><div class="sp-card-title"><h3>كم تكلف كل عملية؟</h3><p>ما يُخصم عند كل تصدير</p></div></div>';
    html += '  <div class="sp-costs">';
    html += costRow('smartphone', 'بناء APK', unlimited ? 'بدون نقاط' : pts(costs.apk, fmt), false, false);
    html += costRow('monitor', 'بناء EXE', unlimited ? 'بدون نقاط' : pts(costs.exe, fmt), false, true);
    html += costRow('file-code-2', 'تصدير HTML', 'مجاني', true, false);
    html += costRow('folder-archive', 'ملفات المشروع (منفصلة أو ZIP)', 'مجاني', true, false);
    html += '  </div>';
    html += '</div>';

    html += '<div class="sp-card">';
    html += '  <div class="sp-card-head"><span class="sp-card-icon"><i data-lucide="repeat"></i></span><div class="sp-card-title"><h3>' + (unlimited ? 'الاستخدام العادل' : 'كيف تعمل النقاط؟') + '</h3><p>' + (unlimited ? 'حتى لا يتأثر بقية العملاء' : 'بالتفصيل') + '</p></div></div>';
    html += '  <ul class="sp-list">';
    if (unlimited) {
      html += '<li>لا يوجد حد لعدد المشاريع.</li>';
      html += '<li>نضع حداً يومياً لعمليات البناء لحماية الخادم' + (d.points.daily ? '، وهو حالياً ' + fmt(d.points.daily) + ' عملية' : '') + '.</li>';
      html += '<li>يكفي هذا الحد الاستخدام المعتاد. إذا احتجت أكثر، تواصل معنا ونرفعه.</li>';
    } else {
      html += '<li>تبدأ حسابك بـ <b>' + fmt(5) + '</b> نقاط.</li>';
      html += '<li>نضيف لك <b>' + fmt(weekly) + '</b> نقطة كل يوم أحد (بتوقيت UTC).</li>';
      html += '<li>لا يزيد رصيدك عن <b>' + fmt(maxGold) + '</b> نقطة، وعند الوصول إليه لا نضيف المزيد.</li>';
      html += '<li>النقاط التي تُخصم تعود إليك إذا فشل البناء أو ألغيته.</li>';
    }
    html += '  </ul>';
    html += '</div>';
    html += '</div>';

    /* ---------- 5) سياسة الخصم والاسترداد ---------- */
    html += '<div class="sp-card sp-policy">';
    html += '  <div class="sp-card-head"><span class="sp-card-icon green"><i data-lucide="shield-check"></i></span><div class="sp-card-title"><h3>الخصم والاسترداد</h3><p>حتى لا تتفاجأ برصيدك</p></div></div>';
    html += '  <ul class="sp-list">';
    if (!unlimited) html += '<li>تُخصم النقاط فعلاً عند بدء البناء، وبعد أن توافق على نافذة التأكيد داخل المحرر.</li>';
    html += '<li>إذا فشل البناء لأي سبب، أو ألغيته قبل أن ينتهي، <b>تعود النقاط إلى رصيدك تلقائياً</b>.</li>';
    html += '<li>تصدير HTML وملفات المشروع لا يخصم أي نقاط.</li>';
    html += '<li>كل خصم وإرجاع يظهر في سجل العمليات أدناه.</li>';
    if (plan === 'pro') html += '<li>إذا ألغيت Pro خلال أقل من 7 أيام ولم تستهلك أكثر من 15 نقطة، نُرجع لك المبلغ كاملاً. بعد ذلك لا يُرجع المبلغ، وتبقى المزايا حتى نهاية الفترة المدفوعة.</li>';
    html += '  </ul>';
    html += '</div>';

    /* ---------- 6) آخر العمليات ---------- */
    html += '<div class="sp-card">';
    html += '  <div class="sp-card-head"><span class="sp-card-icon"><i data-lucide="history"></i></span><div class="sp-card-title"><h3>آخر العمليات</h3><p>آخر ' + fmt(8) + ' عمليات على رصيدك</p></div></div>';
    if (d.log && d.log.length) {
      html += '<div class="sp-log">';
      d.log.forEach(function(it) {
        var delta = parseInt(it.delta, 10) || 0;
        var when = parseServerDate(it.created_at);
        html += '<div class="sp-log-row">';
        html += '  <span class="sp-log-dot ' + (delta > 0 ? 'plus' : (delta < 0 ? 'minus' : 'zero')) + '"></span>';
        html += '  <span class="sp-log-reason">' + esc(REASON_LABELS[it.reason] || it.reason || '') + '</span>';
        html += '  <span class="sp-log-time">' + (when ? Tico.formatRelative(when.toISOString()) : '') + '</span>';
        html += '  <span class="sp-log-delta ' + (delta > 0 ? 'plus' : (delta < 0 ? 'minus' : '')) + '">' + (delta > 0 ? '+' : (delta < 0 ? '−' : '')) + fmt(Math.abs(delta)) + '</span>';
        html += '</div>';
      });
      html += '</div>';
    } else {
      html += '<p class="sp-empty">لا توجد عمليات بعد.</p>';
    }
    html += '</div>';

    /* ---------- 7) مقارنة الخطط ---------- */
    html += '<div class="sp-card">';
    html += '  <div class="sp-card-head"><span class="sp-card-icon"><i data-lucide="columns-3"></i></span><div class="sp-card-title"><h3>مقارنة الخطط</h3><p>اختر ما يناسب استخدامك</p></div></div>';
    html += '  <div class="sp-compare">';
    html += compareCard('free', plan, fmt);
    html += compareCard('pro', plan, fmt);
    html += compareCard('business', plan, fmt);
    html += '  </div>';
    html += '</div>';

    /* ---------- 8) المدفوعات ---------- */
    var showPayments = plan !== 'free' || (Array.isArray(d.payments) && d.payments.length > 0);
    if (showPayments) {
      html += '<div class="sp-card">';
      html += '  <div class="sp-card-head"><span class="sp-card-icon"><i data-lucide="receipt"></i></span><div class="sp-card-title"><h3>سجل المدفوعات</h3><p>فواتيرك السابقة</p></div></div>';
      if (!d.payments || d.payments.length === 0) {
        html += '<p class="sp-empty">لا توجد مدفوعات بعد. ستظهر هنا بعد أول عملية دفع.</p>';
      } else {
        html += '<div class="s-payments-list">';
        d.payments.forEach(function(p) {
          var cls = p.status === 'succeeded' ? 'success' : (p.status === 'failed' ? 'failed' : 'pending');
          var icon = p.status === 'succeeded' ? 'check-circle-2' : (p.status === 'failed' ? 'x-circle' : 'clock');
          var planName = p.plan === 'pro' ? 'Pro' : (p.plan === 'business' ? 'Business' : 'اشتراك');
          var billing = p.billing === 'yearly' ? 'سنوي' : (p.billing === 'monthly' ? 'شهري' : '');
          html += '<div class="s-payment-item">';
          html += '  <span class="s-payment-status ' + cls + '"><i data-lucide="' + icon + '"></i></span>';
          html += '  <div class="s-payment-info"><div class="s-payment-title">' + esc(planName) + (billing ? ' — ' + billing : '') + '</div><div class="s-payment-date">' + Tico.formatDate(p.paid_at || p.created_at) + '</div></div>';
          html += '  <div class="s-payment-amount">' + Tico.formatAmount(p.amount_cents, p.currency) + '</div>';
          html += '</div>';
        });
        html += '</div>';
      }
      html += '</div>';
    }

    container.innerHTML = html;
    Tico.refreshIcons();
    attachHandlers();
  }

  function pts(x, fmt) {
    x = parseInt(x, 10) || 0;
    return fmt(x) + (x === 1 ? ' نقطة' : ' نقاط');
  }

  function costRow(icon, label, value, free, soon) {
    return '<div class="sp-cost-row' + (soon ? ' soon' : '') + '"><span><i data-lucide="' + icon + '"></i> ' + label + (soon ? ' <em>قريباً</em>' : '') + '</span><b class="' + (free ? 'free' : '') + '">' + value + '</b></div>';
  }

  function planFeatures(plan, fmt) {
    if (plan === 'business') {
      return [
        { icon: 'folder', text: 'مشاريع <strong>غير محدودة</strong>' },
        { icon: 'smartphone', text: 'بناء APK و EXE <strong>بدون نقاط</strong>' },
        { icon: 'shield-check', text: 'بدون إعلانات' },
        { icon: 'award', text: 'بدون علامة Tico Code' },
        { icon: 'users', text: 'فريق ومستخدمون متعددون' },
        { icon: 'key-round', text: 'تسجيل دخول موحد (SSO)' },
        { icon: 'receipt', text: 'فواتير رسمية' },
        { icon: 'headphones', text: 'دعم بأولوية' }
      ];
    }
    if (plan === 'pro') {
      return [
        { icon: 'folder', text: '<strong>' + fmt(100) + '</strong> مشروع' },
        { icon: 'gem', text: '<strong>' + fmt(20) + '</strong> نقطة كل أسبوع' },
        { icon: 'database', text: 'تجمع حتى <strong>' + fmt(60) + '</strong> نقطة' },
        { icon: 'shield-check', text: 'بدون إعلانات' },
        { icon: 'award', text: 'بدون علامة Tico Code' },
        { icon: 'wifi-off', text: 'تطبيقات تعمل بدون إنترنت' },
        { icon: 'file-signature', text: 'توقيع تلقائي للتطبيق' },
        { icon: 'headphones', text: 'دعم فني' }
      ];
    }
    return [
      { icon: 'folder', text: '<strong>' + fmt(20) + '</strong> مشروع' },
      { icon: 'gem', text: '<strong>' + fmt(5) + '</strong> نقاط كل أسبوع' },
      { icon: 'database', text: 'تجمع حتى <strong>' + fmt(15) + '</strong> نقطة' },
      { icon: 'code-2', text: 'تصدير HTML <strong>مجاني</strong>' },
      { icon: 'monitor-play', text: 'محرر كامل ومعاينة مباشرة' }
    ];
  }

  function compareCard(id, current, fmt) {
    var data = {
      free: { name: 'Free', price: '$0', icon: 'gift', color: '#00a8cc', items: [fmt(20) + ' مشروع', fmt(5) + ' نقاط كل أسبوع', 'تجمع حتى ' + fmt(15), 'إعلانات وعلامة Tico Code'] },
      pro: { name: 'Pro', price: '$' + fmt(2) + ' / شهر', icon: 'crown', color: '#1ed760', items: [fmt(100) + ' مشروع', fmt(20) + ' نقطة كل أسبوع', 'تجمع حتى ' + fmt(60), 'بدون إعلانات وبدون علامة'] },
      business: { name: 'Business', price: 'سعر مخصص', icon: 'building-2', color: '#8b5cf6', items: ['مشاريع غير محدودة', 'بناء بدون نقاط', 'فريق ومستخدمون متعددون', 'سياسة استخدام عادل'] }
    }[id];
    var isCurrent = id === current;
    var h = '<div class="sp-plan ' + id + (isCurrent ? ' current' : '') + '" style="--plan-color:' + data.color + ';">';
    h += '<div class="sp-plan-head"><span class="sp-plan-icon"><i data-lucide="' + data.icon + '"></i></span><div><b>' + data.name + '</b><small>' + data.price + '</small></div>';
    if (isCurrent) h += '<span class="sp-plan-tag">خطتك</span>';
    h += '</div><ul>';
    data.items.forEach(function(t) { h += '<li><i data-lucide="check"></i>' + t + '</li>'; });
    h += '</ul>';
    if (!isCurrent) {
      if (id === 'pro' && current === 'free') h += '<a class="s-btn s-btn-primary s-btn-sm" href="/pricing?intent=upgrade&plan=pro">الترقية إلى Pro</a>';
      else if (id === 'business') h += '<a class="s-btn s-btn-purple s-btn-sm" href="/contact?subject=business">تواصل معنا</a>';
    }
    h += '</div>';
    return h;
  }

  /* ============================================================
     Handlers
     ============================================================ */
  function attachHandlers() {
    var cancelBtn = document.getElementById('cancelSubBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', openCancelModal);

    var refreshBtn = document.getElementById('refreshPointsBtn');
    if (refreshBtn) refreshBtn.addEventListener('click', async function() {
      var btn = this;
      btn.disabled = true;
      btn.classList.add('spinning');
      try { await Tico.loadSubscriptionPage(); Tico.toast('success', 'تم تحديث الرصيد', 1600); }
      catch (e) { Tico.toast('error', 'تعذر التحديث'); }
    });
  }

  async function openCancelModal() {
    var overlayId = 'cancelConfirmOverlay';
    var existing = document.getElementById(overlayId);
    if (existing) existing.remove();

    var overlay = document.createElement('div');
    overlay.id = overlayId;
    overlay.className = 'modal show';
    overlay.setAttribute('aria-hidden', 'false');
    overlay.innerHTML =
      '<div class="modal-box modal-sm">' +
        '<div class="modal-head">' +
          '<h3><i data-lucide="alert-triangle"></i> <span>إلغاء الاشتراك</span></h3>' +
          '<button type="button" class="modal-close" aria-label="إغلاق"><i data-lucide="x"></i></button>' +
        '</div>' +
        '<div class="modal-body" id="cancelBody"><div class="sub-loading"><div class="spinner"></div></div></div>' +
        '<div class="modal-actions" id="cancelActions" style="display:none;">' +
          '<button type="button" class="btn btn-secondary" data-action="cancel"><i data-lucide="arrow-right"></i> تراجع</button>' +
          '<button type="button" class="btn btn-danger" data-action="confirm"><i data-lucide="x-circle"></i> <span>نعم، ألغِ</span></button>' +
        '</div>' +
      '</div>';

    document.body.appendChild(overlay);
    Tico.refreshIcons();
    document.body.classList.add('modal-open');

    function close() {
      overlay.classList.remove('show');
      document.body.classList.remove('modal-open');
      document.removeEventListener('keydown', onKey);
      setTimeout(function(){ if (overlay.parentNode) overlay.parentNode.removeChild(overlay); }, 250);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    overlay.querySelector('.modal-close').addEventListener('click', close);
    overlay.querySelector('[data-action="cancel"]').addEventListener('click', close);

    // هل الإلغاء يستحق استرداد المبلغ؟
    var preview = null;
    try { preview = await Tico.api('subscriptions/cancel-preview'); } catch (e) { preview = null; }
    var elig = preview && preview.eligibility ? preview.eligibility : null;
    var fmt = Tico.formatNumber;
    var body = overlay.querySelector('#cancelBody');
    var refundable = !!(elig && elig.eligible);
    var until = preview && preview.access_until ? Tico.formatDate(preview.access_until) : 'نهاية الفترة المدفوعة';

    var html = '<div class="confirm-box"><div class="confirm-icon"><i data-lucide="' + (refundable ? 'badge-check' : 'x-circle') + '"></i></div>';
    html += '<div class="confirm-title">هل تريد إلغاء الاشتراك؟</div>';
    if (refundable) {
      html += '<p class="confirm-desc"><b>يمكنك استرداد المبلغ كاملاً.</b> ألغيت خلال أقل من ' + fmt(elig.window_days) + ' أيام، واستهلكت ' + fmt(elig.points_used) + ' نقطة فقط (الحد ' + fmt(elig.max_points) + ').</p>';
      html += '<p class="confirm-desc">عند التأكيد: نُرجع المبلغ، وينتهي اشتراكك فوراً، وتفقد مزايا Pro، ويصبح أقصى رصيد لك ' + fmt(15) + ' نقطة.</p>';
    } else {
      var why = '';
      if (elig && elig.reason === 'after_window') why = 'مرّت أكثر من ' + fmt(elig.window_days) + ' أيام على اشتراكك، لذلك لا يُرجع المبلغ.';
      else if (elig && elig.reason === 'points_used') why = 'استهلكت ' + fmt(elig.points_used) + ' نقطة (أكثر من ' + fmt(elig.max_points) + ')، لذلك لا يُرجع المبلغ.';
      else if (elig && elig.reason === 'renewal') why = 'هذا اشتراك مجدَّد، والمبلغ المدفوع لا يُرجع.';
      else if (elig && elig.reason === 'refunded_before') why = 'سبق أن استرددت مبلغاً، لذلك لا يُرجع المبلغ مرة أخرى.';
      else why = 'لا يُرجع المبلغ المدفوع في هذه الحالة.';
      html += '<p class="confirm-desc">' + why + '</p>';
      html += '<p class="confirm-desc">تبقى مزايا خطتك حتى <b>' + until + '</b>، ثم تعود إلى الخطة المجانية ويصبح أقصى رصيد لك ' + fmt(15) + ' نقطة.</p>';
    }
    html += '</div>';
    body.innerHTML = html;
    var actions = overlay.querySelector('#cancelActions');
    actions.style.display = '';
    actions.querySelector('[data-action="confirm"] span').textContent = refundable ? 'ألغِ واسترد المبلغ' : 'نعم، ألغِ';
    Tico.refreshIcons();

    actions.querySelector('[data-action="confirm"]').addEventListener('click', async function() {
      var btn = this;
      var orig = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i data-lucide="loader-2" class="spin"></i> جاري الإلغاء...';
      Tico.refreshIcons();
      try {
        var r = await Tico.api('subscriptions/cancel', { method: 'POST', body: {} });
        Tico.toast('success', (r && r.message) || 'تم إلغاء الاشتراك', 5000);
        close();
        await Tico.loadSubscriptionPage();
      } catch(e) {
        Tico.toast('error', e.message || 'تعذر الإلغاء');
        btn.disabled = false;
        btn.innerHTML = orig;
        Tico.refreshIcons();
      }
    });
  }

  /* ============================================================
     احتفال بالترقية
     ============================================================ */
  Tico.celebrateUpgrade = function(plan) {
    var theme = getPlanTheme(plan);
    launchConfetti(theme.confetti);
    setTimeout(function() {
      var box = document.createElement('div');
      box.className = 's-celebrate';
      box.style.borderColor = theme.main;
      box.innerHTML =
        '<span class="s-celebrate-icon" style="background:' + theme.gradient + ';"><i data-lucide="' + theme.icon + '"></i></span>' +
        '<div class="s-celebrate-title" style="color:' + theme.dark + ';">' + theme.title + '</div>' +
        '<div class="s-celebrate-sub">' + theme.subtitle + '</div>';
      document.body.appendChild(box);
      Tico.refreshIcons();
      requestAnimationFrame(function(){ box.classList.add('show'); });
      setTimeout(function() {
        box.classList.remove('show');
        setTimeout(function(){ if (box.parentNode) box.parentNode.removeChild(box); }, 400);
      }, 3000);
    }, 500);
  };

  console.log('[Tico] 08-subscription loaded');
})();