/**
 * src/routes/points.ts
 * نظام النقاط الموحد — عملة واحدة (gold)
 * STARTING_GOLD = 5
 *
 * ✅ إصلاحات أمنية (Stage 2):
 *  - spend ذرّي (UPDATE ... WHERE gold >= amount) → لا double-spend ولا سباق (race)
 *  - التكلفة تُحدَّد من الخادم فقط (لا يمكن للعميل خصم مبلغ مختلف)
 *  - refund مرتبط بعملية خصم محددة (spend_id)، مرة واحدة فقط، وخلال مدة محدودة
 *    (كان يمكن لأي مستخدم استدعاؤه لرفع رصيده إلى 15 بلا إنفاق)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAuth, requireAdmin, type AuthUser } from '../middleware/auth';
import { nowISO } from '../lib/helpers';

type PointsContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const points = new Hono<PointsContext>();

// 🎯 الحدود حسب الخطة
//  Free: +5 أسبوعياً، سقف 15
//  Pro: +20 أسبوعياً، سقف 60
//  Business: بدون نظام نقاط (بناء غير محدود ضمن سياسة الاستخدام العادل)
export type PlanName = 'free' | 'pro' | 'business';
export const PLAN_POINTS: Record<PlanName, { weekly: number; max: number }> = {
  free: { weekly: 5, max: 15 },
  pro: { weekly: 20, max: 60 },
  business: { weekly: 0, max: 0 },
};
export const MAX_GOLD = PLAN_POINTS.free.max;
export const WEEKLY_GOLD = PLAN_POINTS.free.weekly;
export const STARTING_GOLD = 5;

// سياسة الاستخدام العادل لـ Business (قابلة للتعديل حسب قدرة الخادم)
export const BUSINESS_DAILY_BUILD_LIMIT = 40;

/** حد نقاط مخصص يضعه المشرف لمستخدم معيّن (يتجاوز سقف الخطة) */
export async function getMaxOverride(env: Env, userId: number): Promise<number | null> {
  try {
    const row = await env.DB.prepare('SELECT max_override FROM user_points WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first<{ max_override: number | null }>();
    return row && row.max_override != null ? row.max_override : null;
  } catch {
    return null; // قبل تنفيذ migration 0009 لا يوجد العمود
  }
}

export async function effectiveCap(env: Env, userId: number, plan: PlanName): Promise<number> {
  const o = await getMaxOverride(env, userId);
  return o != null && o >= 0 ? o : capForPlan(plan);
}

/** سقف الرصيد حسب الخطة (Business يستخدم سقف Pro لأي رصيد قديم) */
export function capForPlan(plan: PlanName): number {
  return plan === 'business' ? PLAN_POINTS.pro.max : PLAN_POINTS[plan].max;
}

// 🎯 التكاليف
export const COST_APK_GOLD = 1;
export const COST_EXE_GOLD = 2;
export const COST_HTML_GOLD = 0;

const SPEND_COSTS: Record<string, number> = {
  spend_apk: COST_APK_GOLD,
  spend_exe: COST_EXE_GOLD,
};

// أقصى مدة يُسمح فيها باسترداد عملية خصم (ست ساعات)
const REFUND_WINDOW_SECONDS = 6 * 60 * 60;

function parseLimit(v: string | undefined, def: number, max: number): number {
  const n = parseInt(v || '', 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(1, n));
}

async function ensurePointsRow(env: Env, userId: number): Promise<{ gold: number }> {
  try {
    const row = await env.DB.prepare('SELECT gold FROM user_points WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first<{ gold: number }>();

    if (row) return { gold: row.gold || 0 };

    // INSERT OR IGNORE: يمنع تكرار الصف عند طلبين متزامنين
    const ins = await env.DB.prepare(
      'INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at) VALUES (?, 0, ?, ?, ?)'
    )
      .bind(userId, STARTING_GOLD, nowISO(), nowISO())
      .run();

    if (ins.meta && ins.meta.changes) {
      try {
        await env.DB.prepare(
          `INSERT INTO points_log (user_id, type, delta, reason, balance_after, created_at)
           VALUES (?, 'gold', ?, 'starting_grant', ?, ?)`
        )
          .bind(userId, STARTING_GOLD, STARTING_GOLD, nowISO())
          .run();
      } catch {}
      return { gold: STARTING_GOLD };
    }

    const again = await env.DB.prepare('SELECT gold FROM user_points WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first<{ gold: number }>();
    return { gold: again?.gold || 0 };
  } catch {
    return { gold: 0 };
  }
}

async function getUserPlan(env: Env, userId: number): Promise<PlanName> {
  try {
    const row = await env.DB.prepare(
      'SELECT plan, status, next_payment_at FROM subscriptions WHERE user_id = ? LIMIT 1'
    )
      .bind(userId)
      .first<{ plan: string; status: string; next_payment_at: string | null }>();
    if (!row) return 'free';

    if (row.status === 'active') {
      if (row.plan === 'pro' || row.plan === 'business') return row.plan as any;
      return 'free';
    }

    // cancelled لكن ضمن الفترة المدفوعة → يحتفظ بمزايا الخطة
    if (row.status === 'cancelled' && row.next_payment_at) {
      const nextMs = new Date(row.next_payment_at.replace(' ', 'T') + 'Z').getTime();
      if (Number.isFinite(nextMs) && nextMs > Date.now()) {
        if (row.plan === 'pro' || row.plan === 'business') return row.plan as any;
      }
    }

    return 'free';
  } catch {
    return 'free';
  }
}

async function recordLog(
  env: Env,
  userId: number,
  delta: number,
  reason: string,
  balanceAfter: number,
  adminUserId: number | null,
  details: string | null
): Promise<number | null> {
  try {
    const r = await env.DB.prepare(
      `INSERT INTO points_log (user_id, type, delta, reason, balance_after, admin_user_id, details, created_at)
       VALUES (?, 'gold', ?, ?, ?, ?, ?, ?)`
    )
      .bind(userId, delta, reason, balanceAfter, adminUserId, details, nowISO())
      .run();
    return (r.meta && (r.meta.last_row_id as number)) || null;
  } catch (e) {
    console.error('recordLog:', e);
    return null;
  }
}

/**
 * ✅ عند انتهاء مزايا Pro يرجع الرصيد إلى سقف Free (15) — كان يبقى 60 بعد الإلغاء.
 * تُستدعى عند قراءة الرصيد أو الخصم لمن خطته الفعلية Free.
 */
export async function clampToFreeCap(env: Env, userId: number): Promise<void> {
  try {
    const cap = await effectiveCap(env, userId, 'free');
    const row = await env.DB.prepare('SELECT gold FROM user_points WHERE user_id = ? LIMIT 1')
      .bind(userId)
      .first<{ gold: number }>();
    if (!row || (row.gold || 0) <= cap) return;
    const excess = row.gold - cap;
    const upd = await env.DB.prepare('UPDATE user_points SET gold = ?, updated_at = ? WHERE user_id = ? AND gold > ?')
      .bind(cap, nowISO(), userId, cap)
      .run();
    if (upd.meta && upd.meta.changes) {
      await recordLog(env, userId, -excess, 'plan_downgrade', cap, null, 'انتهت مزايا Pro');
    }
  } catch (e) {
    console.error('clampToFreeCap:', e);
  }
}

async function readGold(env: Env, userId: number): Promise<number> {
  const row = await env.DB.prepare('SELECT gold FROM user_points WHERE user_id = ? LIMIT 1')
    .bind(userId)
    .first<{ gold: number }>();
  return row?.gold || 0;
}

/* ============================================================
   GET /api/points/costs
   ============================================================ */
points.get('/costs', async (c) => {
  return success(c, {
    costs: { apk: COST_APK_GOLD, exe: COST_EXE_GOLD, html: COST_HTML_GOLD },
  });
});

/* ============================================================
   GET /api/points/balance
   ============================================================ */
points.get('/balance', requireAuth, async (c) => {
  const me = c.get('user')!;
  let row = await ensurePointsRow(c.env, me.user_id);
  const plan = await getUserPlan(c.env, me.user_id);
  if (plan === 'free' && row.gold > (await effectiveCap(c.env, me.user_id, 'free'))) {
    await clampToFreeCap(c.env, me.user_id);
    row = await ensurePointsRow(c.env, me.user_id);
  }
  const rules = PLAN_POINTS[plan];
  const maxShown = plan === 'business' ? rules.max : await effectiveCap(c.env, me.user_id, plan);

  return success(c, {
    balance: {
      gold: row.gold,
      max_gold: maxShown,
      weekly_gold: rules.weekly,
      starting_gold: STARTING_GOLD,
    },
    plan,
    unlimited: plan === 'business',
    fair_use_daily_limit: plan === 'business' ? BUSINESS_DAILY_BUILD_LIMIT : null,
    plans: PLAN_POINTS,
    costs: { apk: COST_APK_GOLD, exe: COST_EXE_GOLD, html: COST_HTML_GOLD },
  });
});

/* ============================================================
   GET /api/points/log
   ============================================================ */
points.get('/log', requireAuth, async (c) => {
  const me = c.get('user')!;
  const limit = parseLimit(c.req.query('limit'), 50, 200);

  try {
    const rows = await c.env.DB.prepare(
      `SELECT id, type, delta, reason, balance_after, details, created_at
       FROM points_log WHERE user_id = ?
       ORDER BY id DESC LIMIT ${limit}`
    )
      .bind(me.user_id)
      .all();

    return success(c, {
      log: rows.results || [],
      count: (rows.results || []).length,
    });
  } catch (e: any) {
    console.error('points log:', e);
    return fail(c, 'تعذر جلب السجل', 500);
  }
});

/* ============================================================
   POST /api/points/spend
   Body: { amount, reason: 'spend_apk'|'spend_exe', project_identifier?, details? }
   Returns: { spend_id, new_balance, delta, no_op }
   ============================================================ */
points.post('/spend', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const amount = parseInt(body.amount, 10);
  const reason = String(body.reason || '').toLowerCase();
  const projectIdentifier = body.project_identifier ? String(body.project_identifier).substring(0, 200) : null;
  const details = body.details ? String(body.details).substring(0, 300) : null;

  if (!Number.isFinite(amount) || amount <= 0) {
    return fail(c, 'amount غير صالح', 400);
  }
  if (!(reason in SPEND_COSTS)) {
    return fail(c, 'reason غير صالح', 400);
  }
  // ✅ التكلفة يحددها الخادم فقط
  if (amount !== SPEND_COSTS[reason]) {
    return fail(c, 'amount غير مطابق للتكلفة الفعلية', 400, { code: 'invalid_amount' });
  }

  const plan = await getUserPlan(c.env, me.user_id);

  // ✅ الميزات المدفوعة: "بدون إنترنت" وإزالة العلامة المائية للخطط المدفوعة فقط
  const features = body.features && typeof body.features === 'object' ? body.features : {};
  if (plan === 'free' && (features.offline === true || features.watermark === false)) {
    return fail(c, 'تشغيل التطبيق بدون إنترنت وإزالة العلامة المائية متاحان في الخطط المدفوعة فقط.', 403, {
      code: 'paid_feature',
    });
  }

  // Business = بناء بدون نقاط، ضمن سياسة الاستخدام العادل
  if (plan === 'business') {
    try {
      const used = await c.env.DB.prepare(
        `SELECT COUNT(*) AS n FROM points_log
         WHERE user_id = ? AND reason LIKE 'business_%' AND created_at >= datetime('now', '-1 day')`
      )
        .bind(me.user_id)
        .first<{ n: number }>();
      if ((used?.n || 0) >= BUSINESS_DAILY_BUILD_LIMIT) {
        return fail(
          c,
          'وصلت إلى حد الاستخدام العادل اليومي للبناء. جرّب لاحقاً أو تواصل معنا لرفع الحد.',
          429,
          { code: 'fair_use_limit', limit: BUSINESS_DAILY_BUILD_LIMIT }
        );
      }
    } catch (e) {
      console.error('fair use check:', e);
    }
    const current = await ensurePointsRow(c.env, me.user_id);
    await recordLog(c.env, me.user_id, 0, reason.replace('spend_', 'business_'), current.gold, null, projectIdentifier ? `project: ${projectIdentifier}` : null);
    return success(c, {
      message: 'خطة Business: بناء بدون خصم نقاط',
      delta: 0,
      new_balance: current.gold,
      no_op: true,
      spend_id: null,
      plan,
    });
  }

  await ensurePointsRow(c.env, me.user_id);
  if (plan === 'free') await clampToFreeCap(c.env, me.user_id);

  try {
    // ✅ خصم ذرّي: ينجح فقط إذا كان الرصيد كافياً، حتى مع طلبات متزامنة
    const upd = await c.env.DB.prepare(
      'UPDATE user_points SET gold = gold - ?, updated_at = ? WHERE user_id = ? AND gold >= ?'
    )
      .bind(amount, nowISO(), me.user_id, amount)
      .run();

    if (!upd.meta || !upd.meta.changes) {
      const current = await readGold(c.env, me.user_id);
      return fail(c, 'رصيدك غير كافٍ', 402, {
        code: 'insufficient_balance',
        current,
        required: amount,
      });
    }

    const newVal = await readGold(c.env, me.user_id);
    const spendId = await recordLog(
      c.env,
      me.user_id,
      -amount,
      reason,
      newVal,
      null,
      projectIdentifier ? `project: ${projectIdentifier}${details ? ' | ' + details : ''}` : details
    );

    return success(c, {
      message: `تم خصم ${amount} من رصيدك`,
      delta: -amount,
      new_balance: newVal,
      no_op: false,
      spend_id: spendId,
      plan,
    });
  } catch (e: any) {
    console.error('spend:', e);
    return fail(c, 'تعذر الخصم', 500);
  }
});

/* ============================================================
   POST /api/points/refund
   Body: { spend_id, details? }
   ✅ لا يعمل إلا مع عملية خصم حقيقية تخص المستخدم، مرة واحدة، خلال 6 ساعات
   ============================================================ */
points.post('/refund', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const spendId = parseInt(body.spend_id, 10);
  const note = body.details ? String(body.details).substring(0, 200) : '';

  if (!Number.isFinite(spendId) || spendId <= 0) {
    return fail(c, 'spend_id مطلوب', 400, { code: 'spend_id_required' });
  }

  try {
    const spend = await c.env.DB.prepare(
      `SELECT id, delta, reason, created_at FROM points_log
       WHERE id = ? AND user_id = ? AND type = 'gold' AND delta < 0
         AND reason IN ('spend_apk', 'spend_exe')
       LIMIT 1`
    )
      .bind(spendId, me.user_id)
      .first<{ id: number; delta: number; reason: string; created_at: string }>();

    if (!spend) {
      return fail(c, 'عملية الخصم غير موجودة', 404, { code: 'spend_not_found' });
    }

    const createdMs = new Date(String(spend.created_at).replace(' ', 'T') + 'Z').getTime();
    if (!Number.isFinite(createdMs) || Date.now() - createdMs > REFUND_WINDOW_SECONDS * 1000) {
      return fail(c, 'انتهت مهلة الاسترداد لهذه العملية', 400, { code: 'refund_window_expired' });
    }

    const amount = -spend.delta;
    const marker = `refund_of:${spend.id};`;

    // ✅ قفل ذرّي: الإدراج ينجح مرة واحدة فقط لكل عملية خصم
    const ins = await c.env.DB.prepare(
      `INSERT INTO points_log (user_id, type, delta, reason, balance_after, details, created_at)
       SELECT ?, 'gold', ?, 'refund_spend', 0, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM points_log WHERE user_id = ? AND reason = 'refund_spend' AND details LIKE ?
       )`
    )
      .bind(me.user_id, amount, marker + note, nowISO(), me.user_id, marker + '%')
      .run();

    if (!ins.meta || !ins.meta.changes) {
      const current = await readGold(c.env, me.user_id);
      return success(c, {
        message: 'تم استرداد هذه العملية مسبقاً',
        delta: 0,
        new_balance: current,
        already_refunded: true,
      });
    }

    const refundPlan = await getUserPlan(c.env, me.user_id);
    await c.env.DB.prepare(
      'UPDATE user_points SET gold = MAX(gold, MIN(?, gold + ?)), updated_at = ? WHERE user_id = ?'
    )
      .bind(await effectiveCap(c.env, me.user_id, refundPlan), amount, nowISO(), me.user_id)
      .run();

    const newVal = await readGold(c.env, me.user_id);

    try {
      await c.env.DB.prepare('UPDATE points_log SET balance_after = ? WHERE id = ?')
        .bind(newVal, ins.meta.last_row_id)
        .run();
    } catch {}

    return success(c, {
      message: `تم استرداد ${amount}`,
      delta: amount,
      new_balance: newVal,
      already_refunded: false,
    });
  } catch (e: any) {
    console.error('refund:', e);
    return fail(c, 'تعذر الاسترداد', 500);
  }
});

/* ============================================================
   POST /api/points/admin-grant
   ============================================================ */
points.post('/admin-grant', requireAdmin, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const targetId = parseInt(body.user_id, 10);
  const amount = parseInt(body.amount, 10);
  const reason = String(body.reason || 'admin_grant').substring(0, 200);

  if (!Number.isFinite(targetId) || targetId <= 0) return fail(c, 'user_id غير صالح', 400);
  if (!Number.isFinite(amount) || amount <= 0) return fail(c, 'amount غير صالح', 400);

  const target = await c.env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: number; username: string }>();
  if (!target) return fail(c, 'المستخدم غير موجود', 404);

  const balance = await ensurePointsRow(c.env, targetId);
  const targetPlan = await getUserPlan(c.env, targetId);
  const cap = await effectiveCap(c.env, targetId, targetPlan);
  const newVal = Math.min(cap, balance.gold + amount);
  const delta = newVal - balance.gold;

  if (delta <= 0) {
    return fail(c, `وصل للحد الأقصى (${cap})`, 400, { code: 'max_reached', max: cap });
  }

  try {
    await c.env.DB.prepare('UPDATE user_points SET gold = MIN(?, gold + ?), updated_at = ? WHERE user_id = ?')
      .bind(cap, amount, nowISO(), targetId)
      .run();

    const finalVal = await readGold(c.env, targetId);
    await recordLog(c.env, targetId, delta, reason, finalVal, me.user_id, null);

    return success(c, {
      message: `تم إضافة ${delta} نقطة لـ ${target.username}`,
      delta,
      new_balance: finalVal,
    });
  } catch (e: any) {
    console.error('admin-grant:', e);
    return fail(c, 'تعذر التحديث', 500);
  }
});

/* ============================================================
   POST /api/points/admin-deduct
   ============================================================ */
points.post('/admin-deduct', requireAdmin, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const targetId = parseInt(body.user_id, 10);
  const amount = parseInt(body.amount, 10);
  const reason = String(body.reason || 'admin_deduct').substring(0, 200);

  if (!Number.isFinite(targetId) || targetId <= 0) return fail(c, 'user_id غير صالح', 400);
  if (!Number.isFinite(amount) || amount <= 0) return fail(c, 'amount غير صالح', 400);

  const target = await c.env.DB.prepare('SELECT id, username FROM users WHERE id = ?')
    .bind(targetId)
    .first<{ id: number; username: string }>();
  if (!target) return fail(c, 'المستخدم غير موجود', 404);

  const balance = await ensurePointsRow(c.env, targetId);
  const newVal = Math.max(0, balance.gold - amount);
  const delta = newVal - balance.gold;

  if (delta === 0) {
    return fail(c, 'الرصيد صفر — لا يمكن الخصم', 400);
  }

  try {
    await c.env.DB.prepare('UPDATE user_points SET gold = MAX(0, gold - ?), updated_at = ? WHERE user_id = ?')
      .bind(amount, nowISO(), targetId)
      .run();

    const finalVal = await readGold(c.env, targetId);
    await recordLog(c.env, targetId, delta, reason, finalVal, me.user_id, null);

    return success(c, {
      message: `تم خصم ${Math.abs(delta)} من ${target.username}`,
      delta,
      new_balance: finalVal,
    });
  } catch (e: any) {
    console.error('admin-deduct:', e);
    return fail(c, 'تعذر التحديث', 500);
  }
});

export { getUserPlan };
export default points;