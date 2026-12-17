/**
 * src/routes/subscriptions.ts
 * إدارة الاشتراكات الكاملة (Stripe + تحقق + webhook + إدارة)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAuth, requireAdmin, type AuthUser } from '../middleware/auth';
import { nowISO } from '../lib/helpers';
import {
  stripeRequest,
  verifyStripeWebhook,
  scheduleStripeCancellation,
  cancelStripeSubscription,
  refundLatestSubscriptionPayment,
  type StripeCheckoutSession,
} from '../lib/stripe';
import { PLAN_POINTS, capForPlan, clampToFreeCap } from './points';

type SubContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const subs = new Hono<SubContext>();

/* ============================================================
   Plan definitions
   ============================================================ */

interface PlanDef {
  id: 'pro' | 'business';
  name: string;
  nameEn: string;
  prices: {
    monthly: { amountCents: number; currency: string };
    yearly: { amountCents: number; currency: string };
  };
  features: string[];
  limits: {
    maxProjects: number;
    weeklyPoints: number;
    maxPoints: number;
    unlimitedBuilds: boolean;
    noAds: boolean;
    noWatermark: boolean;
    offlineApps: boolean;
    digitalSignature: boolean;
  };
}

const PLANS: Record<'pro' | 'business', PlanDef> = {
  pro: {
    id: 'pro',
    name: 'تيكو كود Pro',
    nameEn: 'Tico Code Pro',
    prices: {
      monthly: { amountCents: 200, currency: 'usd' },
      yearly: { amountCents: 2000, currency: 'usd' },
    },
    features: [
      '100 مشروع',
      '20 نقطة بناء كل أسبوع',
      'تجمع حتى 60 نقطة',
      'بدون إعلانات',
      'بدون علامة مائية',
      'تطبيقات تعمل بدون إنترنت',
      'توقيع رقمي تلقائي',
      'دعم فني أولوية',
    ],
    limits: {
      maxProjects: 100,
      weeklyPoints: 20,
      maxPoints: 60,
      unlimitedBuilds: false,
      noAds: true,
      noWatermark: true,
      offlineApps: true,
      digitalSignature: true,
    },
  },
  business: {
    id: 'business',
    name: 'تيكو كود Business',
    nameEn: 'Tico Code Business',
    prices: {
      monthly: { amountCents: 4900, currency: 'usd' },
      yearly: { amountCents: 49000, currency: 'usd' },
    },
    features: [
      'مشاريع غير محدودة',
      'بناء APK و EXE بدون نظام نقاط (حسب سياسة الاستخدام العادل)',
      'مستخدمون متعددون',
      'SSO وتسجيل موحد',
      'فاتورة رسمية',
      'SLA وضمان',
      'تكاملات API',
      'مدير حساب مخصص',
      'تدريب فريقك',
    ],
    limits: {
      maxProjects: -1,
      weeklyPoints: 0,
      maxPoints: 0,
      unlimitedBuilds: true,
      noAds: true,
      noWatermark: true,
      offlineApps: true,
      digitalSignature: true,
    },
  },
};

const FREE_LIMITS = {
  maxProjects: 20,
  weeklyPoints: 5,
  maxPoints: 15,
  unlimitedBuilds: false,
  noAds: false,
  noWatermark: false,
  offlineApps: false,
  digitalSignature: false,
};

/* ============================================================
   Helpers
   ============================================================ */

function getPeriodDays(billing: 'monthly' | 'yearly'): number {
  return billing === 'yearly' ? 365 : 30;
}

async function getSubscription(env: Env, userId: number): Promise<any | null> {
  try {
    const row = await env.DB.prepare(
      'SELECT * FROM subscriptions WHERE user_id = ? LIMIT 1'
    )
      .bind(userId)
      .first<any>();
    if (!row) return null;

    // Auto-expire
    let status = row.status;
    if (status === 'active' && row.next_payment_at) {
      const next = new Date(row.next_payment_at).getTime();
      if (Number.isFinite(next) && Date.now() > next + 3 * 86400 * 1000) {
        status = 'expired';
      }
    }

    return { ...row, status };
  } catch {
    return null;
  }
}

async function ensureSubscriptionRow(env: Env, userId: number): Promise<any> {
  let sub = await getSubscription(env, userId);
  if (sub) return sub;

  try {
    await env.DB.prepare(
      `INSERT INTO subscriptions (user_id, plan, status, started_at) VALUES (?, 'free', 'active', ?)`
    )
      .bind(userId, nowISO())
      .run();
    return await getSubscription(env, userId);
  } catch {
    return null;
  }
}

function getEffectivePlan(sub: any): 'free' | 'pro' | 'business' {
  if (!sub) return 'free';

  if (sub.status === 'active') {
    if (sub.plan === 'pro' || sub.plan === 'business') return sub.plan;
    return 'free';
  }

  // ✅ جديد: اشتراك ملغى لكن لم تنتهِ الفترة المدفوعة → يحتفظ بالوصول
  if (sub.status === 'cancelled' && sub.next_payment_at) {
    const nextMs = new Date(sub.next_payment_at).getTime();
    if (Number.isFinite(nextMs) && nextMs > Date.now()) {
      if (sub.plan === 'pro' || sub.plan === 'business') return sub.plan;
    }
  }

  return 'free';
}

function getPlanLimits(plan: string) {
  if (plan === 'pro') return PLANS.pro.limits;
  if (plan === 'business') return PLANS.business.limits;
  return FREE_LIMITS;
}

/**
 * Activates a paid plan and records payment. Idempotent via checkout_session_id.
 */
/* ============================================================
   قرارات الاشتراك
   ============================================================ */
// عند الترقية إلى Pro: 20 نقطة تُضاف فوق الرصيد الحالي (بحد أقصى 60)
const PRO_UPGRADE_BONUS = 20;
// الاسترداد الكامل عند الإلغاء: خلال أقل من 7 أيام من الاشتراك، وبشرط ألا يستهلك أكثر من 15 نقطة
// (ملاحظة: وثيقة القرار ذكرت الرقمين 15 و20، والمعتمد هنا 15 — غيّره من هنا إن لزم)
const REFUND_WINDOW_DAYS = 7;
const REFUND_MAX_POINTS_USED = 15;

function parseDbDate(str: string | null | undefined): Date | null {
  if (!str) return null;
  const s = String(str).trim();
  const d = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? s.replace(' ', 'T') + 'Z' : s);
  return isNaN(d.getTime()) ? null : d;
}

async function grantProUpgradeBonus(env: Env, userId: number): Promise<number> {
  try {
    await env.DB.prepare(
      'INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at) VALUES (?, 0, ?, ?, ?)'
    )
      .bind(userId, PLAN_POINTS.free.weekly, nowISO(), nowISO())
      .run();

    const before = await env.DB.prepare('SELECT gold FROM user_points WHERE user_id = ?')
      .bind(userId)
      .first<{ gold: number }>();
    const cap = capForPlan('pro');
    await env.DB.prepare('UPDATE user_points SET gold = MIN(?, gold + ?), updated_at = ? WHERE user_id = ?')
      .bind(cap, PRO_UPGRADE_BONUS, nowISO(), userId)
      .run();
    const after = await env.DB.prepare('SELECT gold FROM user_points WHERE user_id = ?')
      .bind(userId)
      .first<{ gold: number }>();
    const granted = (after?.gold || 0) - (before?.gold || 0);
    if (granted > 0) {
      await env.DB.prepare(
        `INSERT INTO points_log (user_id, type, delta, reason, balance_after, details, created_at)
         VALUES (?, 'gold', ?, 'pro_upgrade_bonus', ?, ?, ?)`
      )
        .bind(userId, granted, after?.gold || 0, 'ترقية إلى Pro', nowISO())
        .run();
    }
    return granted;
  } catch (e) {
    console.error('grantProUpgradeBonus:', e);
    return 0;
  }
}

export interface RefundEligibility {
  eligible: boolean;
  reason: 'ok' | 'not_pro' | 'manual' | 'renewal' | 'after_window' | 'points_used' | 'refunded_before';
  days_since: number | null;
  points_used: number;
  window_days: number;
  max_points: number;
}

async function computeRefundEligibility(env: Env, userId: number, sub: any): Promise<RefundEligibility> {
  const base = { days_since: null as number | null, points_used: 0, window_days: REFUND_WINDOW_DAYS, max_points: REFUND_MAX_POINTS_USED };
  if (!sub || sub.plan !== 'pro') return { ...base, eligible: false, reason: 'not_pro' };
  if (!sub.stripe_subscription_id) return { ...base, eligible: false, reason: 'manual' };

  try {
    // لا استرداد لمن استُرد له مبلغ سابقاً (منع تكرار الاشتراك/الاسترداد لبناء مجاني)
    const prev = await env.DB.prepare(
      "SELECT id FROM payments WHERE user_id = ? AND status = 'refunded' LIMIT 1"
    )
      .bind(userId)
      .first();
    if (prev) return { ...base, eligible: false, reason: 'refunded_before' };

    const pays = await env.DB.prepare(
      "SELECT id, paid_at FROM payments WHERE user_id = ? AND status = 'succeeded' AND stripe_subscription_id = ? ORDER BY id DESC"
    )
      .bind(userId, sub.stripe_subscription_id)
      .all<any>();
    const list = pays.results || [];
    if (list.length === 0) return { ...base, eligible: false, reason: 'manual' };
    if (list.length > 1) return { ...base, eligible: false, reason: 'renewal' };

    const paidAt = parseDbDate(list[0].paid_at);
    if (!paidAt) return { ...base, eligible: false, reason: 'manual' };
    const days = (Date.now() - paidAt.getTime()) / 86400000;

    const paidStr = String(list[0].paid_at);
    const spent = await env.DB.prepare(
      "SELECT COALESCE(SUM(-delta), 0) AS n FROM points_log WHERE user_id = ? AND reason IN ('spend_apk','spend_exe') AND created_at >= ?"
    )
      .bind(userId, paidStr)
      .first<{ n: number }>();
    const refunded = await env.DB.prepare(
      "SELECT COALESCE(SUM(delta), 0) AS n FROM points_log WHERE user_id = ? AND reason = 'refund_spend' AND created_at >= ?"
    )
      .bind(userId, paidStr)
      .first<{ n: number }>();
    const used = Math.max(0, (spent?.n || 0) - (refunded?.n || 0));

    const out = { ...base, days_since: Math.round(days * 10) / 10, points_used: used };
    if (days >= REFUND_WINDOW_DAYS) return { ...out, eligible: false, reason: 'after_window' };
    if (used > REFUND_MAX_POINTS_USED) return { ...out, eligible: false, reason: 'points_used' };
    return { ...out, eligible: true, reason: 'ok' };
  } catch (e) {
    console.error('computeRefundEligibility:', e);
    return { ...base, eligible: false, reason: 'manual' };
  }
}

async function activatePlan(
  env: Env,
  userId: number,
  plan: 'pro' | 'business',
  billing: 'monthly' | 'yearly',
  checkoutSessionId: string | null,
  stripeSubscriptionId: string | null,
  stripeCustomerId: string | null,
  stripeEventId: string | null,
  amountCents: number | null
): Promise<{ success: boolean; alreadyProcessed: boolean; error?: string }> {
  // Idempotency: if payment for this session exists, do nothing
  if (checkoutSessionId) {
    try {
      const existing = await env.DB.prepare(
        'SELECT id FROM payments WHERE stripe_checkout_session_id = ? LIMIT 1'
      )
        .bind(checkoutSessionId)
        .first();
      if (existing) {
        return { success: true, alreadyProcessed: true };
      }
    } catch {}
  }

  const now = new Date();
  const next = new Date(now.getTime() + getPeriodDays(billing) * 86400 * 1000);
  const nowStr = now.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
  const nextStr = next.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');

  let subscriptionId: number;
  let wasPaidBefore = false;
  try {
    const existing = await env.DB.prepare(
      'SELECT id, started_at, plan, status, next_payment_at FROM subscriptions WHERE user_id = ? LIMIT 1'
    )
      .bind(userId)
      .first<any>();

    if (existing) {
      wasPaidBefore =
        (existing.plan === 'pro' || existing.plan === 'business') &&
        (existing.status === 'active' ||
          (existing.status === 'cancelled' && !!parseDbDate(existing.next_payment_at) && parseDbDate(existing.next_payment_at)!.getTime() > Date.now()));
      subscriptionId = existing.id;
      const startedAt = existing.started_at || nowStr;
      await env.DB.prepare(
        `UPDATE subscriptions
         SET plan = ?, billing = ?, status = 'active',
             started_at = ?, last_payment_at = ?, next_payment_at = ?,
             cancelled_at = NULL,
             stripe_customer_id = COALESCE(?, stripe_customer_id),
             stripe_subscription_id = COALESCE(?, stripe_subscription_id)
         WHERE user_id = ?`
      )
        .bind(plan, billing, startedAt, nowStr, nextStr, stripeCustomerId, stripeSubscriptionId, userId)
        .run();
    } else {
      const r = await env.DB.prepare(
        `INSERT INTO subscriptions
         (user_id, plan, billing, status, started_at, last_payment_at, next_payment_at,
          stripe_customer_id, stripe_subscription_id)
         VALUES (?, ?, ?, 'active', ?, ?, ?, ?, ?)`
      )
        .bind(userId, plan, billing, nowStr, nowStr, nextStr, stripeCustomerId, stripeSubscriptionId)
        .run();
      subscriptionId = r.meta.last_row_id as number;
    }
  } catch (e: any) {
    console.error('activatePlan subscription:', e);
    return { success: false, alreadyProcessed: false, error: String(e) };
  }

  // Record payment
  try {
    const amount = amountCents !== null ? amountCents : (PLANS[plan].prices[billing]?.amountCents || 0);
    await env.DB.prepare(
      `INSERT INTO payments
       (user_id, subscription_id, amount_cents, currency, billing, plan, status, paid_at,
        stripe_checkout_session_id, stripe_event_id, stripe_subscription_id)
       VALUES (?, ?, ?, 'USD', ?, ?, 'succeeded', ?, ?, ?, ?)`
    )
      .bind(
        userId,
        subscriptionId,
        amount,
        billing,
        plan,
        nowStr,
        checkoutSessionId,
        stripeEventId,
        stripeSubscriptionId
      )
      .run();
  } catch (e: any) {
    console.error('activatePlan payment:', e);
  }

  // ✅ عند الترقية إلى Pro تُضاف 20 نقطة فوق الرصيد فوراً (لا تُضاف عند التجديد)
  if (plan === 'pro' && !wasPaidBefore) {
    await grantProUpgradeBonus(env, userId);
  }

  return { success: true, alreadyProcessed: false };
}

/* ============================================================
   GET /api/subscriptions/plans — public
   ============================================================ */

subs.get('/plans', async (c) => {
  return success(c, {
    plans: {
      free: {
        id: 'free',
        name: 'الخطة المجانية',
        nameEn: 'Free',
        prices: { monthly: { amountCents: 0, currency: 'usd' }, yearly: { amountCents: 0, currency: 'usd' } },
        features: [
          '20 مشروعاً',
          '5 نقاط بناء كل أسبوع',
          'تجمع حتى 15 نقطة',
          'بناءات HTML غير محدودة',
          'محرر أكواد كامل + معاينة حية',
        ],
        limits: FREE_LIMITS,
      },
      pro: PLANS.pro,
      business: PLANS.business,
    },
    stripe_configured: !!(c.env.STRIPE_SECRET_KEY && c.env.STRIPE_SECRET_KEY.startsWith('sk_')),
  });
});

/* ============================================================
   GET /api/subscriptions/current
   ============================================================ */

subs.get('/current', requireAuth, async (c) => {
  const me = c.get('user')!;
  const sub = await ensureSubscriptionRow(c.env, me.user_id);

  const effective = getEffectivePlan(sub);
  const limits = getPlanLimits(effective);

  // Recent payments
  let payments: any[] = [];
  try {
    const r = await c.env.DB.prepare(
      `SELECT id, amount_cents, currency, billing, plan, status, paid_at, created_at
       FROM payments WHERE user_id = ? AND status = 'succeeded'
       ORDER BY id DESC LIMIT 20`
    )
      .bind(me.user_id)
      .all();
    payments = r.results || [];
  } catch {}

  return success(c, {
    subscription: sub
      ? {
          id: sub.id,
          plan: sub.plan,
          effective_plan: effective,
          billing: sub.billing,
          status: sub.status,
          started_at: sub.started_at,
          last_payment_at: sub.last_payment_at,
          next_payment_at: sub.next_payment_at,
          cancelled_at: sub.cancelled_at,
        }
      : {
          plan: 'free',
          effective_plan: 'free',
          billing: null,
          status: 'active',
          started_at: null,
          last_payment_at: null,
          next_payment_at: null,
          cancelled_at: null,
        },
    limits,
    payments,
  });
});

/* ============================================================
   POST /api/subscriptions/checkout
   Body: { plan: 'pro'|'business', billing: 'monthly'|'yearly' }
   ============================================================ */

subs.post('/checkout', requireAuth, async (c) => {
  const me = c.get('user')!;

  if (!c.env.STRIPE_SECRET_KEY) {
    return fail(c, 'بوابة الدفع غير مهيأة', 503, { code: 'stripe_not_configured' });
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const plan = String(body.plan || '').toLowerCase();
  const billing = String(body.billing || 'monthly').toLowerCase();

  if (plan !== 'pro' && plan !== 'business') {
    return fail(c, 'الخطة غير صالحة', 400);
  }
  if (billing !== 'monthly' && billing !== 'yearly') {
    return fail(c, 'دورة الفوترة غير صالحة', 400);
  }

  // Check if already on this plan
  const currentSub = await getSubscription(c.env, me.user_id);
  if (currentSub && currentSub.status === 'active' && currentSub.plan === plan) {
    return fail(c, 'أنت مشترك بالفعل في هذه الخطة', 409, { code: 'already_subscribed' });
  }

  const planDef = PLANS[plan];
  const price = planDef.prices[billing];
  const baseUrl = (c.env.APP_BASE_URL || 'https://tico-code-web.ticoarab.workers.dev').replace(/\/$/, '');

  const payload: Record<string, any> = {
    mode: 'subscription',
    line_items: [
      {
        price_data: {
          currency: price.currency,
          product_data: {
            name: planDef.nameEn,
            description: planDef.name,
          },
          unit_amount: price.amountCents,
          recurring: {
            interval: billing === 'yearly' ? 'year' : 'month',
          },
        },
        quantity: 1,
      },
    ],
    success_url: `${baseUrl}/checkout?session_id={CHECKOUT_SESSION_ID}&plan=${plan}&billing=${billing}`,
    cancel_url: `${baseUrl}/checkout?canceled=1`,
    customer_email: me.email,
    client_reference_id: String(me.user_id),
    metadata: {
      user_id: String(me.user_id),
      username: me.username,
      plan,
      billing,
    },
    subscription_data: {
      metadata: {
        user_id: String(me.user_id),
        username: me.username,
        plan,
        billing,
      },
    },
    allow_promotion_codes: 'true',
    billing_address_collection: 'auto',
  };

  const res = await stripeRequest<StripeCheckoutSession>(
    c.env.STRIPE_SECRET_KEY,
    '/checkout/sessions',
    'POST',
    payload
  );

  if (!res.ok || !res.data?.url) {
    console.error('stripe checkout create:', res.error);
    return fail(c, 'تعذر إنشاء جلسة الدفع', 500, {
      code: 'checkout_failed',
    });
  }

  return success(c, {
    message: 'تم إنشاء جلسة الدفع',
    url: res.data.url,
    session_id: res.data.id,
    plan,
    billing,
  });
});

/* ============================================================
   POST /api/subscriptions/verify
   Body: { session_id: 'cs_...' }
   يتحقق من الدفع بعد redirect من Stripe
   ============================================================ */

subs.post('/verify', requireAuth, async (c) => {
  const me = c.get('user')!;

  if (!c.env.STRIPE_SECRET_KEY) {
    return fail(c, 'بوابة الدفع غير مهيأة', 503);
  }

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const sessionId = String(body.session_id || '').trim();
  if (!sessionId.startsWith('cs_')) {
    return fail(c, 'session_id غير صالح', 400);
  }

  // Retrieve session from Stripe
  const res = await stripeRequest<StripeCheckoutSession>(
    c.env.STRIPE_SECRET_KEY,
    `/checkout/sessions/${sessionId}`,
    'GET'
  );

  if (!res.ok || !res.data) {
    return fail(c, 'تعذر التحقق من جلسة الدفع', 500);
  }

  const session = res.data;

  // Verify session belongs to this user
  const metaUserId = parseInt(session.metadata?.user_id || '0', 10);
  if (metaUserId !== me.user_id) {
    return fail(c, 'الجلسة لا تنتمي لحسابك', 403);
  }

  // Verify payment
  if (session.payment_status !== 'paid' && session.status !== 'complete') {
    return fail(c, 'لم يتم الدفع بعد', 400, {
      code: 'not_paid',
      payment_status: session.payment_status,
      status: session.status,
    });
  }

  const plan = (session.metadata?.plan || '').toLowerCase();
  const billing = (session.metadata?.billing || 'monthly').toLowerCase();

  if (plan !== 'pro' && plan !== 'business') {
    return fail(c, 'خطة غير صالحة في الجلسة', 400);
  }
  if (billing !== 'monthly' && billing !== 'yearly') {
    return fail(c, 'دورة فوترة غير صالحة', 400);
  }

  const result = await activatePlan(
    c.env,
    me.user_id,
    plan,
    billing as 'monthly' | 'yearly',
    sessionId,
    session.subscription || null,
    session.customer || null,
    null,
    session.amount_total || null
  );

  if (!result.success) {
    return fail(c, 'تعذر تفعيل الخطة', 500);
  }

  return success(c, {
    message: result.alreadyProcessed
      ? 'تم التحقق (الخطة مفعلة مسبقاً)'
      : 'تم تفعيل خطتك بنجاح',
    already_processed: result.alreadyProcessed,
    plan,
    billing,
  });
});
/* ============================================================
   POST /api/subscriptions/cancel
   Body: { immediate?: boolean }
   ============================================================ */

/* ============================================================
   GET /api/subscriptions/cancel-preview — هل الإلغاء يستحق استرداد المبلغ؟
   ============================================================ */
subs.get('/cancel-preview', requireAuth, async (c) => {
  const me = c.get('user')!;
  const sub = await getSubscription(c.env, me.user_id);
  if (!sub || sub.status !== 'active' || sub.plan === 'free') {
    return fail(c, 'لا يوجد اشتراك نشط مدفوع', 400);
  }
  const elig = await computeRefundEligibility(c.env, me.user_id, sub);
  return success(c, {
    plan: sub.plan,
    eligibility: elig,
    access_until: sub.next_payment_at || null,
    downgraded_points_cap: PLAN_POINTS.free.max,
  });
});

subs.post('/cancel', requireAuth, async (c) => {
  const me = c.get('user')!;

  const sub = await getSubscription(c.env, me.user_id);
  if (!sub || sub.status !== 'active' || sub.plan === 'free') {
    return fail(c, 'لا يوجد اشتراك نشط مدفوع لإلغائه', 400);
  }

  const elig = await computeRefundEligibility(c.env, me.user_id, sub);
  const now = nowISO();

  /* ---------- الحالة 1: استرداد كامل + إنهاء فوري ---------- */
  if (elig.eligible) {
    const refund = await refundLatestSubscriptionPayment(c.env.STRIPE_SECRET_KEY, sub.stripe_subscription_id || null);
    if (!refund.ok) {
      console.error('refund failed:', refund.error);
      return fail(c, 'تعذر استرداد المبلغ لدى بوابة الدفع. لم يُلغَ اشتراكك، حاول لاحقاً أو تواصل مع الدعم.', 502, {
        code: 'refund_failed',
      });
    }
    // إنهاء الاشتراك في Stripe فوراً (بعد الاسترداد)
    const endNow = await cancelStripeSubscription(c.env.STRIPE_SECRET_KEY, sub.stripe_subscription_id || null);
    if (!endNow.ok && !endNow.skipped) console.error('immediate cancel failed:', endNow.error);

    try {
      await c.env.DB.prepare(
        `UPDATE subscriptions SET status = 'expired', cancelled_at = ?, next_payment_at = ? WHERE user_id = ?`
      )
        .bind(now, now, me.user_id)
        .run();
      await c.env.DB.prepare(
        `UPDATE payments SET status = 'refunded'
         WHERE id = (SELECT id FROM payments WHERE user_id = ? AND status = 'succeeded' ORDER BY id DESC LIMIT 1)`
      )
        .bind(me.user_id)
        .run();
    } catch (e: any) {
      console.error('refund db update:', e);
    }
    await clampToFreeCap(c.env, me.user_id);

    try {
      await c.env.DB.prepare(
        `INSERT INTO user_activity_log (user_id, action, details, ip_address, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(
          me.user_id,
          'subscription_refunded',
          JSON.stringify({ plan: sub.plan, days_since: elig.days_since, points_used: elig.points_used }),
          c.req.header('CF-Connecting-IP') || '',
          (c.req.header('User-Agent') || '').substring(0, 500),
          now
        )
        .run();
    } catch {}

    return success(c, {
      message: 'تم إلغاء اشتراكك واسترداد المبلغ كاملاً. قد يستغرق ظهوره في حسابك البنكي عدة أيام.',
      refunded: true,
      eligibility: elig,
    });
  }

  /* ---------- الحالة 2: إلغاء بدون استرداد (تبقى المزايا حتى نهاية الفترة) ---------- */
  // ✅ مالي: أوقف التجديد في Stripe أولاً (نهاية الفترة) وإلا يستمر الخصم من العميل
  const stripeCancel = await scheduleStripeCancellation(c.env.STRIPE_SECRET_KEY, sub.stripe_subscription_id || null);
  if (!stripeCancel.ok && !stripeCancel.skipped) {
    console.error('stripe cancel failed:', stripeCancel.error);
    return fail(c, 'تعذر إلغاء الاشتراك لدى بوابة الدفع. حاول لاحقاً أو تواصل مع الدعم.', 502, { code: 'stripe_cancel_failed' });
  }

  try {
    await c.env.DB.prepare(
      `UPDATE subscriptions SET status = 'cancelled', cancelled_at = ? WHERE user_id = ?`
    )
      .bind(now, me.user_id)
      .run();
  } catch (e: any) {
    return fail(c, 'تعذر الإلغاء', 500);
  }

  // Log
  try {
    await c.env.DB.prepare(
      `INSERT INTO user_activity_log (user_id, action, details, ip_address, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        me.user_id,
        'subscription_cancelled',
        JSON.stringify({ plan: sub.plan, billing: sub.billing }),
        c.req.header('CF-Connecting-IP') || '',
        (c.req.header('User-Agent') || '').substring(0, 500),
        now
      )
      .run();
  } catch {}

  return success(c, {
    message: 'تم إلغاء الاشتراك. تبقى مزايا Pro حتى نهاية الفترة المدفوعة، ثم تعود إلى الخطة المجانية ويصبح أقصى رصيد لك 15 نقطة.',
    refunded: false,
    refund_reason: elig.reason,
    access_until: sub.next_payment_at || null,
    eligibility: elig,
  });
});

/* ============================================================
   POST /api/subscriptions/admin-activate (admin only — لاختبار بدون Stripe)
   Body: { user_id, plan, billing }
   ============================================================ */

subs.post('/admin-activate', requireAdmin, async (c) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const userId = parseInt(body.user_id, 10);
  const plan = String(body.plan || '').toLowerCase();
  const billing = String(body.billing || 'monthly').toLowerCase();

  if (!Number.isFinite(userId) || userId <= 0) {
    return fail(c, 'user_id غير صالح', 400);
  }
  if (plan !== 'pro' && plan !== 'business') {
    return fail(c, 'الخطة غير صالحة', 400);
  }
  if (billing !== 'monthly' && billing !== 'yearly') {
    return fail(c, 'دورة الفوترة غير صالحة', 400);
  }

  const result = await activatePlan(
    c.env,
    userId,
    plan,
    billing as 'monthly' | 'yearly',
    null,
    null,
    null,
    null,
    null
  );

  if (!result.success) {
    return fail(c, 'تعذر التفعيل', 500);
  }

  return success(c, {
    message: `تم تفعيل ${plan} (${billing}) يدوياً للمستخدم #${userId}`,
    user_id: userId,
    plan,
    billing,
  });
});

/* ============================================================
   GET /api/subscriptions/admin-all (admin only)
   ============================================================ */

subs.get('/admin-all', requireAdmin, async (c) => {
  const limit = Math.min(200, Math.max(1, parseInt(c.req.query('limit') || '100', 10)));
  const offset = Math.max(0, parseInt(c.req.query('offset') || '0', 10));

  try {
    const rows = await c.env.DB.prepare(
      `SELECT s.id, s.user_id, s.plan, s.billing, s.status, s.started_at,
              s.last_payment_at, s.next_payment_at, s.cancelled_at,
              u.username, u.email
       FROM subscriptions s
       LEFT JOIN users u ON u.id = s.user_id
       ORDER BY s.id DESC LIMIT ${limit} OFFSET ${offset}`
    ).all();

    const totalRow = await c.env.DB.prepare('SELECT COUNT(*) as c FROM subscriptions').first<{ c: number }>();

    return success(c, {
      total: totalRow?.c || 0,
      returned: (rows.results || []).length,
      subscriptions: rows.results || [],
    });
  } catch {
    return fail(c, 'تعذر جلب الاشتراكات', 500);
  }
});

/* ============================================================
   POST /api/subscriptions/webhook (public — بدون auth)
   Stripe webhook handler
   ============================================================ */

subs.post('/webhook', async (c) => {
  const signature = c.req.header('Stripe-Signature') || '';
  const webhookSecret = c.env.STRIPE_WEBHOOK_SECRET || '';

  if (!webhookSecret) {
    return c.text('webhook not configured', 503);
  }

  // Get raw body
  let rawBody = '';
  try {
    rawBody = await c.req.text();
  } catch {
    return c.text('cannot read body', 400);
  }

  const verify = await verifyStripeWebhook(rawBody, signature, webhookSecret);
  if (!verify.valid) {
    console.error('stripe webhook verify failed:', verify.reason);
    return c.text('invalid signature', 400);
  }

  let event: any = null;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return c.text('invalid json', 400);
  }

  const eventId = String(event.id || '');
  const eventType = String(event.type || '');

  // Idempotency: check if we already processed this event
  if (eventId) {
    try {
      const existing = await c.env.DB.prepare(
        'SELECT id FROM payments WHERE stripe_event_id = ? LIMIT 1'
      )
        .bind(eventId)
        .first();
      if (existing) {
        return c.json({ received: true, already_processed: true });
      }
    } catch {}
  }

  try {
    /* ---- checkout.session.completed ---- */
    if (eventType === 'checkout.session.completed') {
      const session = event.data?.object || {};
      const metaUserId = parseInt(session.metadata?.user_id || session.client_reference_id || '0', 10);
      const plan = (session.metadata?.plan || '').toLowerCase();
      const billing = (session.metadata?.billing || 'monthly').toLowerCase();

      if (
        metaUserId > 0 &&
        (plan === 'pro' || plan === 'business') &&
        (billing === 'monthly' || billing === 'yearly')
      ) {
        await activatePlan(
          c.env,
          metaUserId,
          plan,
          billing as 'monthly' | 'yearly',
          String(session.id || ''),
          String(session.subscription || '') || null,
          String(session.customer || '') || null,
          eventId || null,
          typeof session.amount_total === 'number' ? session.amount_total : null
        );
      }
    }

    /* ---- invoice.paid (renewal) ---- */
    else if (eventType === 'invoice.paid') {
      const invoice = event.data?.object || {};
      const metaUserId = parseInt(invoice.subscription_details?.metadata?.user_id || '0', 10);
      const plan = (invoice.subscription_details?.metadata?.plan || '').toLowerCase();
      const billing = (invoice.subscription_details?.metadata?.billing || 'monthly').toLowerCase();

      if (
        metaUserId > 0 &&
        (plan === 'pro' || plan === 'business') &&
        (billing === 'monthly' || billing === 'yearly') &&
        invoice.billing_reason !== 'subscription_create'
      ) {
        // Renewal
        const now = new Date();
        const next = new Date(now.getTime() + getPeriodDays(billing as 'monthly' | 'yearly') * 86400 * 1000);
        const nowStr = now.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
        const nextStr = next.toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');

        try {
          await c.env.DB.prepare(
            `UPDATE subscriptions
             SET last_payment_at = ?, next_payment_at = ?, status = 'active'
             WHERE user_id = ?`
          )
            .bind(nowStr, nextStr, metaUserId)
            .run();

          const subRow = await c.env.DB.prepare(
            'SELECT id FROM subscriptions WHERE user_id = ? LIMIT 1'
          )
            .bind(metaUserId)
            .first<{ id: number }>();

          if (subRow) {
            await c.env.DB.prepare(
              `INSERT INTO payments
               (user_id, subscription_id, amount_cents, currency, billing, plan, status, paid_at,
                stripe_event_id, stripe_invoice_id)
               VALUES (?, ?, ?, 'USD', ?, ?, 'succeeded', ?, ?, ?)`
            )
              .bind(
                metaUserId,
                subRow.id,
                typeof invoice.amount_paid === 'number' ? invoice.amount_paid : 0,
                billing,
                plan,
                nowStr,
                eventId,
                String(invoice.id || '')
              )
              .run();
          }
        } catch (e: any) {
          console.error('invoice.paid handler:', e);
        }
      }
    }

    /* ---- invoice.payment_failed ---- */
    else if (eventType === 'invoice.payment_failed') {
      const invoice = event.data?.object || {};
      const metaUserId = parseInt(invoice.subscription_details?.metadata?.user_id || '0', 10);
      const plan = (invoice.subscription_details?.metadata?.plan || '').toLowerCase();

      if (metaUserId > 0) {
        try {
          await c.env.DB.prepare(
            'UPDATE subscriptions SET status = \'expired\' WHERE user_id = ?'
          )
            .bind(metaUserId)
            .run();

          await c.env.DB.prepare(
            `INSERT INTO payments
             (user_id, amount_cents, currency, billing, plan, status, failure_reason,
              stripe_event_id, stripe_invoice_id, created_at)
             VALUES (?, 0, 'USD', ?, ?, 'failed', ?, ?, ?, ?)`
          )
            .bind(
              metaUserId,
              (invoice.subscription_details?.metadata?.billing || 'monthly'),
              plan || null,
              'invoice.payment_failed',
              eventId,
              String(invoice.id || ''),
              nowISO()
            )
            .run();
        } catch (e: any) {
          console.error('invoice.payment_failed handler:', e);
        }
      }
    }

    /* ---- customer.subscription.deleted ---- */
    else if (eventType === 'customer.subscription.deleted') {
      const subObj = event.data?.object || {};
      const metaUserId = parseInt(subObj.metadata?.user_id || '0', 10);
      if (metaUserId > 0) {
        try {
          await c.env.DB.prepare(
            `UPDATE subscriptions SET status = 'cancelled', cancelled_at = ? WHERE user_id = ?`
          )
            .bind(nowISO(), metaUserId)
            .run();
        } catch (e: any) {
          console.error('subscription.deleted handler:', e);
        }
      }
    }

    /* ---- customer.subscription.updated ---- */
    else if (eventType === 'customer.subscription.updated') {
      const subObj = event.data?.object || {};
      const metaUserId = parseInt(subObj.metadata?.user_id || '0', 10);
      if (metaUserId > 0 && subObj.status) {
        try {
          if (subObj.status === 'canceled' || subObj.status === 'unpaid') {
            await c.env.DB.prepare(
              `UPDATE subscriptions SET status = 'cancelled', cancelled_at = ? WHERE user_id = ?`
            )
              .bind(nowISO(), metaUserId)
              .run();
          } else if (subObj.status === 'active' && subObj.cancel_at_period_end) {
            await c.env.DB.prepare(
              `UPDATE subscriptions SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, ?) WHERE user_id = ?`
            )
              .bind(nowISO(), metaUserId)
              .run();
          } else if (subObj.status === 'active') {
            await c.env.DB.prepare(
              `UPDATE subscriptions SET status = 'active' WHERE user_id = ?`
            )
              .bind(metaUserId)
              .run();
          }
        } catch (e: any) {
          console.error('subscription.updated handler:', e);
        }
      }
    }

    return c.json({ received: true });
  } catch (e: any) {
    console.error('stripe webhook processing:', e);
    return c.json({ received: true, error: 'processing_failed' });
  }
});

export default subs;