/**
 * src/routes/admin2.ts  —  واجهة لوحة المشرف الجديدة (تُركَّب تحت /api/admin2)
 *
 * كل المسارات محمية بـ requireAdmin (التحقق من is_admin من قاعدة البيانات في كل طلب).
 * تعيد بناء ما كان في النسخة القديمة (PHP) وتضيف: النقاط، الخطط، النشاط الحقيقي، حظر المشاريع، المشاريع الجماعية.
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAdmin, type AuthUser } from '../middleware/auth';
import { nowISO, getClientIP } from '../lib/helpers';
import { hashPassword } from '../lib/password';
import { isValidEmail, isValidUsername, getUsernameValidationMessage, PASSWORD_MIN_LENGTH } from '../lib/validators';
import { cancelStripeSubscription } from '../lib/stripe';
import { PLAN_POINTS, STARTING_GOLD, effectiveCap, clampToFreeCap, type PlanName } from './points';
import { readPresenceMap } from './presence';

type AdminContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const admin2 = new Hono<AdminContext>();
admin2.use('*', requireAdmin);

/* ============================================================
   Helpers
   ============================================================ */
const EFFECTIVE_PLAN_SQL = `CASE
  WHEN s.status = 'active' AND s.plan IN ('pro','business') THEN s.plan
  WHEN s.status = 'cancelled' AND s.plan IN ('pro','business') AND s.next_payment_at IS NOT NULL
       AND datetime(s.next_payment_at) > datetime('now') THEN s.plan
  ELSE 'free' END`;

async function all<T = any>(env: Env, sql: string, binds: any[] = []): Promise<T[]> {
  try {
    const r = await env.DB.prepare(sql).bind(...binds).all<T>();
    return (r.results || []) as T[];
  } catch (e) {
    console.error('admin2 query:', String(e).substring(0, 200), sql.substring(0, 80));
    return [];
  }
}

async function one<T = any>(env: Env, sql: string, binds: any[] = []): Promise<T | null> {
  try {
    return (await env.DB.prepare(sql).bind(...binds).first<T>()) || null;
  } catch (e) {
    console.error('admin2 query:', String(e).substring(0, 200), sql.substring(0, 80));
    return null;
  }
}

async function num(env: Env, sql: string, binds: any[] = []): Promise<number> {
  const r = await one<any>(env, sql, binds);
  if (!r) return 0;
  const v = Object.values(r)[0] as any;
  return Number(v) || 0;
}

function parseIntSafe(v: any, def: number): number {
  const n = parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? n : def;
}

function clampInt(v: any, min: number, max: number, def: number): number {
  return Math.min(max, Math.max(min, parseIntSafe(v, def)));
}

function str(v: any, max: number): string {
  return String(v ?? '').trim().substring(0, max);
}

function daysAgoSql(n: number): string {
  return `datetime('now','-${Math.floor(n)} days')`;
}

function addDaysDb(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
}

async function logAdmin(c: any, action: string, targetType: string | null, targetId: number | null, identifier: string | null, details: string | null) {
  try {
    const me = c.get('user') as AuthUser;
    await c.env.DB.prepare(
      `INSERT INTO admin_actions_log (admin_username, action_type, target_type, target_id, target_identifier, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(me.username, action, targetType, targetId, identifier, details, getClientIP(c), nowISO())
      .run();
  } catch (e) {
    console.error('logAdmin:', e);
  }
}

async function jsonBody(c: any): Promise<any | null> {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

async function revokeSessionsFor(env: Env, ids: Set<number>): Promise<number> {
  let n = 0;
  try {
    let cursor: string | undefined = undefined;
    for (let i = 0; i < 20; i++) {
      const list: any = await env.KV.list({ prefix: 'session:', cursor });
      for (const key of list.keys) {
        try {
          const raw: any = await env.KV.get(key.name, 'json');
          if (raw && ids.has(raw.user_id)) {
            await env.KV.delete(key.name);
            n++;
          }
        } catch {}
      }
      if (list.list_complete) break;
      cursor = list.cursor;
      if (!cursor) break;
    }
  } catch (e) {
    console.error('revokeSessionsFor:', e);
  }
  return n;
}

/* ============================================================
   GET /overview — نظرة عامة
   ============================================================ */
admin2.get('/overview', async (c) => {
  const env = c.env;
  const presence = await readPresenceMap(env);
  const onlineIds = Array.from(presence.keys());

  const [
    totalUsers, admins, totalProjects, totalFiles, newToday, newWeek, newMonth,
    activeBans, blockedIps, unreadMessages, pendingReports,
    exportsTotal, buildsToday, buildsWeek,
    goldCirculating, pointsSpentWeek, revenueMonth, revenueTotal, activeSubs,
  ] = await Promise.all([
    num(env, 'SELECT COUNT(*) FROM users'),
    num(env, 'SELECT COUNT(*) FROM users WHERE is_admin = 1'),
    num(env, 'SELECT COUNT(*) FROM projects'),
    num(env, 'SELECT COUNT(*) FROM project_files'),
    num(env, `SELECT COUNT(*) FROM users WHERE date(created_at) = date('now')`),
    num(env, `SELECT COUNT(*) FROM users WHERE created_at >= ${daysAgoSql(7)}`),
    num(env, `SELECT COUNT(*) FROM users WHERE created_at >= ${daysAgoSql(30)}`),
    num(env, `SELECT COUNT(*) FROM admin_bans WHERE is_active = 1 AND (banned_until IS NULL OR banned_until > ${Math.floor(Date.now() / 1000)})`),
    num(env, `SELECT COUNT(*) FROM login_blocks WHERE blocked_until > ${Math.floor(Date.now() / 1000)}`),
    num(env, `SELECT COUNT(*) FROM contact_messages WHERE status = 'new'`),
    num(env, `SELECT COUNT(*) FROM reports WHERE status = 'pending'`),
    num(env, 'SELECT COUNT(*) FROM exports_log'),
    num(env, `SELECT COUNT(*) FROM exports_log WHERE type IN ('apk','exe') AND status = 'success' AND date(created_at) = date('now')`),
    num(env, `SELECT COUNT(*) FROM exports_log WHERE type IN ('apk','exe') AND status = 'success' AND created_at >= ${daysAgoSql(7)}`),
    num(env, 'SELECT COALESCE(SUM(gold),0) FROM user_points'),
    num(env, `SELECT COALESCE(SUM(-delta),0) FROM points_log WHERE reason IN ('spend_apk','spend_exe') AND created_at >= ${daysAgoSql(7)}`),
    num(env, `SELECT COALESCE(SUM(amount_cents),0) FROM payments WHERE status = 'succeeded' AND created_at >= ${daysAgoSql(30)}`),
    num(env, `SELECT COALESCE(SUM(amount_cents),0) FROM payments WHERE status = 'succeeded'`),
    num(env, `SELECT COUNT(*) FROM subscriptions WHERE status = 'active' AND plan IN ('pro','business')`),
  ]);

  const planRows = await all<{ plan: string; n: number }>(
    env,
    `SELECT ${EFFECTIVE_PLAN_SQL} AS plan, COUNT(*) AS n FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id GROUP BY plan`
  );
  const byPlan: Record<string, number> = { free: 0, pro: 0, business: 0 };
  planRows.forEach((r) => { byPlan[r.plan] = r.n; });

  const recentUsers = await all(
    env,
    'SELECT id, username, email, created_at FROM users ORDER BY id DESC LIMIT 6'
  );

  // المتصلون الآن (من نظام النشاط الحقيقي)
  let activeNow: any[] = [];
  if (onlineIds.length) {
    const ph = onlineIds.slice(0, 50).map(() => '?').join(',');
    const rows = await all<any>(env, `SELECT id, username, email FROM users WHERE id IN (${ph})`, onlineIds.slice(0, 50));
    activeNow = rows.map((u) => ({ ...u, page: presence.get(u.id)?.page || null, project: presence.get(u.id)?.project || null }));
  }

  // أكثر المستخدمين نشاطاً خلال 24 ساعة
  const topActive = await all(
    env,
    `SELECT id, username, last_activity_at FROM users
     WHERE last_activity_at >= ${daysAgoSql(1)} ORDER BY last_activity_at DESC LIMIT 6`
  );

  // التسجيلات والبناءات خلال آخر 7 أيام
  const signupsByDay = await all<{ d: string; n: number }>(
    env,
    `SELECT date(created_at) AS d, COUNT(*) AS n FROM users WHERE created_at >= ${daysAgoSql(7)} GROUP BY d ORDER BY d`
  );
  const buildsByDay = await all<{ d: string; n: number }>(
    env,
    `SELECT date(created_at) AS d, COUNT(*) AS n FROM exports_log
     WHERE type IN ('apk','exe') AND status = 'success' AND created_at >= ${daysAgoSql(7)} GROUP BY d ORDER BY d`
  );

  const topBuilders = await all(
    env,
    `SELECT u.id, u.username, COUNT(*) AS n FROM exports_log e JOIN users u ON u.id = e.user_id
     WHERE e.type IN ('apk','exe') AND e.status = 'success' AND e.created_at >= ${daysAgoSql(7)}
     GROUP BY u.id ORDER BY n DESC LIMIT 5`
  );

  return success(c, {
    stats: {
      total_users: totalUsers,
      admins,
      online_users: onlineIds.length,
      total_projects: totalProjects,
      total_files: totalFiles,
      new_today: newToday,
      new_week: newWeek,
      new_month: newMonth,
      active_bans: activeBans,
      blocked_ips: blockedIps,
      unread_messages: unreadMessages,
      pending_reports: pendingReports,
      exports_total: exportsTotal,
      builds_today: buildsToday,
      builds_week: buildsWeek,
      gold_circulating: goldCirculating,
      points_spent_week: pointsSpentWeek,
      revenue_month_cents: revenueMonth,
      revenue_total_cents: revenueTotal,
      active_subscriptions: activeSubs,
    },
    by_plan: byPlan,
    recent_users: recentUsers,
    active_now: activeNow,
    top_active: topActive,
    top_builders: topBuilders,
    signups_by_day: signupsByDay,
    builds_by_day: buildsByDay,
  });
});

/* ============================================================
   GET /presence — المتصلون الآن
   ============================================================ */
admin2.get('/presence', async (c) => {
  const presence = await readPresenceMap(c.env);
  const ids = Array.from(presence.keys()).slice(0, 200);
  let users: any[] = [];
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    users = await all(c.env, `SELECT id, username, email FROM users WHERE id IN (${ph})`, ids);
  }
  return success(c, {
    online: users.map((u) => ({ ...u, page: presence.get(u.id)?.page, project: presence.get(u.id)?.project, ts: presence.get(u.id)?.ts })),
    count: presence.size,
  });
});

/* ============================================================
   GET /users — قائمة المستخدمين
   ============================================================ */
admin2.get('/users', async (c) => {
  const env = c.env;
  const search = str(c.req.query('search'), 80);
  const filter = str(c.req.query('filter'), 20) || 'all';
  const plan = str(c.req.query('plan'), 12);
  const sort = str(c.req.query('sort'), 20) || 'newest';
  const limit = clampInt(c.req.query('limit'), 1, 100, 25);
  const page = clampInt(c.req.query('page'), 1, 100000, 1);
  const offset = (page - 1) * limit;

  const presence = await readPresenceMap(env);
  const onlineIds = Array.from(presence.keys());
  const nowSec = Math.floor(Date.now() / 1000);

  const where: string[] = [];
  const binds: any[] = [];

  if (search) {
    const like = `%${search.replace(/[%_]/g, '')}%`;
    if (/^\d+$/.test(search)) { where.push('(u.id = ? OR u.username LIKE ? OR u.email LIKE ?)'); binds.push(parseInt(search, 10), like, like); }
    else { where.push('(u.username LIKE ? OR u.email LIKE ?)'); binds.push(like, like); }
  }
  if (filter === 'online') {
    if (!onlineIds.length) where.push('1 = 0');
    else { where.push(`u.id IN (${onlineIds.slice(0, 500).map(() => '?').join(',')})`); binds.push(...onlineIds.slice(0, 500)); }
  } else if (filter === 'admins') where.push('u.is_admin = 1');
  else if (filter === 'banned') {
    where.push(`EXISTS (SELECT 1 FROM admin_bans b WHERE b.user_id = u.id AND b.is_active = 1 AND (b.banned_until IS NULL OR b.banned_until > ?))`);
    binds.push(nowSec);
  } else if (filter === 'new') where.push(`u.created_at >= ${daysAgoSql(7)}`);
  else if (filter === 'inactive') where.push(`(u.last_activity_at IS NULL OR u.last_activity_at < ${daysAgoSql(30)})`);

  if (['free', 'pro', 'business'].includes(plan)) { where.push(`(${EFFECTIVE_PLAN_SQL}) = ?`); binds.push(plan); }

  const orderMap: Record<string, string> = {
    newest: 'u.id DESC',
    oldest: 'u.id ASC',
    name: 'u.username COLLATE NOCASE ASC',
    activity: 'u.last_activity_at DESC',
    projects: 'projects_count DESC',
    points: 'COALESCE(up.gold,0) DESC',
  };
  const orderBy = orderMap[sort] || orderMap.newest;
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const total = await num(env, `SELECT COUNT(*) FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id ${whereSql}`, binds);

  const rows = await all<any>(
    env,
    `SELECT u.id, u.username, u.email, u.is_admin, u.created_at, u.last_login_at, u.last_activity_at, u.last_activity, u.login_count,
            s.billing, s.status AS sub_status, s.next_payment_at,
            (${EFFECTIVE_PLAN_SQL}) AS plan,
            COALESCE(up.gold, 0) AS gold, up.max_override AS max_override,
            (SELECT COUNT(*) FROM projects p WHERE p.owner = u.username) AS projects_count,
            (SELECT COUNT(*) FROM admin_bans b WHERE b.user_id = u.id AND b.is_active = 1 AND (b.banned_until IS NULL OR b.banned_until > ${nowSec})) AS ban_count
     FROM users u
     LEFT JOIN subscriptions s ON s.user_id = u.id
     LEFT JOIN user_points up ON up.user_id = u.id
     ${whereSql}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...binds, limit, offset]
  );

  const users = rows.map((u) => {
    const planKey = (['free', 'pro', 'business'].includes(u.plan) ? u.plan : 'free') as PlanName;
    const maxGold = u.max_override != null ? u.max_override : PLAN_POINTS[planKey].max;
    const pr = presence.get(u.id);
    return {
      id: u.id,
      username: u.username,
      email: u.email,
      is_admin: u.is_admin === 1,
      created_at: u.created_at,
      last_login_at: u.last_login_at,
      last_activity_at: u.last_activity_at,
      login_count: u.login_count || 0,
      plan: planKey,
      billing: u.billing || null,
      sub_status: u.sub_status || null,
      next_payment_at: u.next_payment_at || null,
      projects_count: u.projects_count || 0,
      gold: u.gold,
      max_gold: planKey === 'business' ? null : maxGold,
      has_points_override: u.max_override != null,
      banned: u.ban_count > 0,
      online: !!pr,
      presence_page: pr ? pr.page : null,
    };
  });

  return success(c, { users, total, page, limit, pages: Math.max(1, Math.ceil(total / limit)), online_total: onlineIds.length });
});

/* ============================================================
   GET /users/:id — تفاصيل مستخدم كاملة
   ============================================================ */
admin2.get('/users/:id', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  if (id <= 0) return fail(c, 'معرف غير صالح', 400);

  const u = await one<any>(
    env,
    `SELECT id, username, email, is_admin, created_at, updated_at, last_login_at, last_login_ip, last_user_agent,
            last_activity_at, last_activity, last_ip, last_country, last_device, last_browser, last_os,
            login_count, email_verified, oauth_provider
     FROM users WHERE id = ?`,
    [id]
  );
  if (!u) return fail(c, 'المستخدم غير موجود', 404);

  const sub = await one<any>(env, 'SELECT * FROM subscriptions WHERE user_id = ?', [id]);
  const planRow = await one<any>(
    env,
    `SELECT (${EFFECTIVE_PLAN_SQL}) AS plan FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id WHERE u.id = ?`,
    [id]
  );
  const plan = ((planRow && planRow.plan) || 'free') as PlanName;
  const pts = await one<any>(env, 'SELECT gold, last_grant_at, max_override FROM user_points WHERE user_id = ?', [id]);
  const cap = await effectiveCap(env, id, plan);

  const presence = await readPresenceMap(env);
  const pr = presence.get(id);

  const projects = await all(
    env,
    `SELECT p.id, p.project_name, p.project_identifier, p.created_at, p.last_saved_at, p.is_banned, p.source, p.source_ext,
            (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS files_count,
            (SELECT COALESCE(SUM(LENGTH(file_content)),0) FROM project_files f WHERE f.project_id = p.id) AS size_bytes
     FROM projects p WHERE p.owner = ? ORDER BY p.id DESC LIMIT 100`,
    [u.username]
  );

  const [pointsLog, exportsLog, payments, bans, activity] = await Promise.all([
    all(env, 'SELECT id, delta, reason, balance_after, details, created_at FROM points_log WHERE user_id = ? ORDER BY id DESC LIMIT 25', [id]),
    all(env, 'SELECT id, project_name, type, file_name, file_size, status, error_message, created_at FROM exports_log WHERE user_id = ? ORDER BY id DESC LIMIT 25', [id]),
    all(env, 'SELECT id, plan, billing, amount_cents, currency, status, paid_at, created_at FROM payments WHERE user_id = ? ORDER BY id DESC LIMIT 25', [id]),
    all(env, 'SELECT id, reason, message, banned_until, is_active, created_at, lifted_at FROM admin_bans WHERE user_id = ? ORDER BY id DESC LIMIT 10', [id]),
    all(env, 'SELECT action, details, ip_address, created_at FROM user_activity_log WHERE user_id = ? ORDER BY id DESC LIMIT 25', [id]),
  ]);

  const totalBuilds = await num(env, `SELECT COUNT(*) FROM exports_log WHERE user_id = ? AND type IN ('apk','exe') AND status = 'success'`, [id]);

  return success(c, {
    user: { ...u, is_admin: u.is_admin === 1 },
    online: !!pr,
    presence: pr || null,
    plan,
    subscription: sub,
    points: {
      gold: pts ? pts.gold : 0,
      max: plan === 'business' ? null : cap,
      override: pts && pts.max_override != null ? pts.max_override : null,
      plan_default_max: PLAN_POINTS[plan].max,
      weekly: PLAN_POINTS[plan].weekly,
      last_grant_at: pts ? pts.last_grant_at : null,
    },
    projects,
    points_log: pointsLog,
    exports_log: exportsLog,
    payments,
    bans,
    activity,
    total_builds: totalBuilds,
  });
});

/* ============================================================
   POST /users — إنشاء مستخدم (بدون تحقق بريد)
   ============================================================ */
admin2.post('/users', async (c) => {
  const env = c.env;
  const body = await jsonBody(c);
  if (!body) return fail(c, 'بيانات غير صالحة', 400);

  const username = str(body.username, 30);
  const email = str(body.email, 190).toLowerCase();
  const password = String(body.password || '');
  const isAdminRole = body.role === 'admin' || body.is_admin === true;
  const plan = ['free', 'pro', 'business'].includes(body.plan) ? body.plan : 'free';

  if (!username || !email || !password) return fail(c, 'الاسم والبريد وكلمة المرور مطلوبة', 400);
  if (!isValidUsername(username)) return fail(c, getUsernameValidationMessage(username), 400, { code: 'invalid_username' });
  if (!isValidEmail(email)) return fail(c, 'صيغة البريد غير صحيحة', 400, { code: 'invalid_email' });
  if (password.length < PASSWORD_MIN_LENGTH || !/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return fail(c, `كلمة المرور ${PASSWORD_MIN_LENGTH} أحرف على الأقل وتحتوي أحرفاً وأرقاماً`, 400, { code: 'weak_password' });
  }

  // كشف التعارض: من يستخدم هذا الاسم / هذا البريد؟
  const conflicts: any[] = [];
  const byName = await one<any>(env, 'SELECT id, username, email FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1', [username]);
  if (byName) conflicts.push({ field: 'username', user: byName });
  const byEmail = await one<any>(env, 'SELECT id, username, email FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1', [email]);
  if (byEmail) conflicts.push({ field: 'email', user: byEmail });
  const ownerOnly = await one<any>(env, 'SELECT owner FROM projects WHERE LOWER(owner) = LOWER(?) LIMIT 1', [username]);
  if (!byName && ownerOnly) conflicts.push({ field: 'username_projects', user: { id: null, username: ownerOnly.owner, email: null } });
  if (conflicts.length) {
    return fail(c, 'يوجد تعارض مع حساب موجود', 409, { code: 'conflict', conflicts });
  }

  let newId = 0;
  try {
    const hash = await hashPassword(password, env.PASSWORD_PEPPER || '');
    const r = await env.DB.prepare(
      `INSERT INTO users (username, email, password_hash, is_admin, email_verified, created_at, updated_at)
       VALUES (?, ?, ?, ?, 1, ?, ?)`
    )
      .bind(username, email, hash, isAdminRole ? 1 : 0, nowISO(), nowISO())
      .run();
    newId = r.meta.last_row_id as number;
  } catch (e: any) {
    console.error('admin2 create user:', e);
    return fail(c, 'تعذر إنشاء الحساب', 500);
  }

  const defaultPrefs = JSON.stringify({
    theme: 'system', fontSize: 16, autoSave: true, saveInterval: 60, saveMode: 'unspecified',
    autoSaveNotify: true, redirectBehavior: 'landing', time: { seconds: 0, unit: 'seconds' },
  });
  try { await env.DB.prepare('INSERT INTO preferences (username, preferences, created_at, updated_at) VALUES (?, ?, ?, ?)').bind(username, defaultPrefs, nowISO(), nowISO()).run(); } catch {}
  try {
    const isPaid = plan !== 'free';
    await env.DB.prepare(
      `INSERT INTO subscriptions (user_id, plan, billing, status, started_at, next_payment_at) VALUES (?, ?, ?, 'active', ?, ?)`
    )
      .bind(newId, plan, isPaid ? 'monthly' : null, nowISO(), isPaid ? addDaysDb(30) : null)
      .run();
  } catch {}
  try {
    await env.DB.prepare('INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at) VALUES (?, 0, ?, ?, ?)')
      .bind(newId, STARTING_GOLD, nowISO(), nowISO())
      .run();
  } catch {}

  await logAdmin(c, 'user_create', 'user', newId, username, `role=${isAdminRole ? 'admin' : 'user'} plan=${plan}`);
  return success(c, { message: 'تم إنشاء المستخدم', user: { id: newId, username, email, is_admin: isAdminRole, plan } });
});

/* ============================================================
   POST /users/:id/points — زيادة / إنقاص / تعيين رصيد النقاط
   ============================================================ */
admin2.post('/users/:id/points', async (c) => {
  const env = c.env;
  const me = c.get('user')!;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);

  const action = String(body.action || '');
  const amount = parseIntSafe(body.amount, -1);
  const ignoreCap = body.ignore_cap === true;
  const note = str(body.reason, 150);
  if (!['add', 'subtract', 'set'].includes(action)) return fail(c, 'إجراء غير صالح', 400);
  if (amount < 0 || amount > 100000) return fail(c, 'الكمية غير صالحة', 400);

  const target = await one<any>(env, 'SELECT id, username FROM users WHERE id = ?', [id]);
  if (!target) return fail(c, 'المستخدم غير موجود', 404);

  await env.DB.prepare('INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at) VALUES (?, 0, 0, ?, ?)').bind(id, nowISO(), nowISO()).run();
  const row = await one<any>(env, 'SELECT gold FROM user_points WHERE user_id = ?', [id]);
  const before = row ? row.gold : 0;

  const planRow = await one<any>(env, `SELECT (${EFFECTIVE_PLAN_SQL}) AS plan FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id WHERE u.id = ?`, [id]);
  const plan = ((planRow && planRow.plan) || 'free') as PlanName;
  const cap = await effectiveCap(env, id, plan);

  let next = before;
  if (action === 'add') next = before + amount;
  else if (action === 'subtract') next = Math.max(0, before - amount);
  else next = amount;
  if (!ignoreCap && next > cap && next > before) next = Math.max(before, cap);

  const delta = next - before;
  await env.DB.prepare('UPDATE user_points SET gold = ?, updated_at = ? WHERE user_id = ?').bind(next, nowISO(), id).run();
  if (delta !== 0) {
    const reason = action === 'subtract' ? 'admin_deduct' : 'admin_grant';
    await env.DB.prepare(
      `INSERT INTO points_log (user_id, type, delta, reason, balance_after, admin_user_id, details, created_at)
       VALUES (?, 'gold', ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, delta, reason, next, me.user_id, note || (action === 'set' ? 'تعيين الرصيد' : null), nowISO())
      .run();
  }
  await logAdmin(c, 'points_' + action, 'user', id, target.username, `${before} → ${next}${ignoreCap ? ' (تجاوز الحد)' : ''}`);
  return success(c, { message: delta === 0 ? 'لا تغيير في الرصيد' : `الرصيد الآن ${next}`, gold: next, delta, capped: !ignoreCap && action !== 'subtract' && next === cap && delta < amount });
});

/* ============================================================
   POST /users/:id/points-limit — الحد الأقصى المخصص للنقاط
   ============================================================ */
admin2.post('/users/:id/points-limit', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);

  const target = await one<any>(env, 'SELECT id, username FROM users WHERE id = ?', [id]);
  if (!target) return fail(c, 'المستخدم غير موجود', 404);

  let value: number | null = null;
  if (body.max !== null && body.max !== undefined && body.max !== '') {
    value = parseIntSafe(body.max, -1);
    if (value < 0 || value > 10000) return fail(c, 'الحد يجب أن يكون بين 0 و 10000', 400);
  }

  await env.DB.prepare('INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at) VALUES (?, 0, 0, ?, ?)').bind(id, nowISO(), nowISO()).run();
  try {
    await env.DB.prepare('UPDATE user_points SET max_override = ?, updated_at = ? WHERE user_id = ?').bind(value, nowISO(), id).run();
  } catch (e) {
    return fail(c, 'نفّذ migration رقم 0009 أولاً (عمود max_override غير موجود)', 500, { code: 'migration_required' });
  }
  await logAdmin(c, 'points_limit', 'user', id, target.username, value == null ? 'إعادة حد الخطة الافتراضي' : `الحد = ${value}`);
  return success(c, { message: value == null ? 'عاد الحد إلى قيمة الخطة' : `الحد الأقصى الآن ${value}`, override: value });
});

/* ============================================================
   POST /users/:id/plan — تغيير الخطة / نوع الفوترة
   ============================================================ */
admin2.post('/users/:id/plan', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);

  const plan = String(body.plan || '');
  const billing = body.billing === 'yearly' ? 'yearly' : 'monthly';
  if (!['free', 'pro', 'business'].includes(plan)) return fail(c, 'خطة غير صالحة', 400);

  const target = await one<any>(env, 'SELECT id, username FROM users WHERE id = ?', [id]);
  if (!target) return fail(c, 'المستخدم غير موجود', 404);

  const sub = await one<any>(env, 'SELECT * FROM subscriptions WHERE user_id = ?', [id]);
  const now = nowISO();
  const isPaid = plan !== 'free';
  const nextPay = isPaid ? addDaysDb(billing === 'yearly' ? 365 : 30) : null;

  // أمان مالي: إذا كان للمستخدم اشتراك Stripe وتنزل خطته إلى Free نوقف الفوترة
  let stripeNote = '';
  if (!isPaid && sub && sub.stripe_subscription_id) {
    const r = await cancelStripeSubscription(env.STRIPE_SECRET_KEY, sub.stripe_subscription_id);
    stripeNote = r.ok ? ' (أُلغي اشتراك Stripe)' : r.skipped ? '' : ' (تعذر إلغاء Stripe: راجعه يدوياً)';
  }

  try {
    if (sub) {
      await env.DB.prepare(
        `UPDATE subscriptions SET plan = ?, billing = ?, status = 'active', next_payment_at = ?, cancelled_at = NULL WHERE user_id = ?`
      )
        .bind(plan, isPaid ? billing : null, nextPay, id)
        .run();
    } else {
      await env.DB.prepare(
        `INSERT INTO subscriptions (user_id, plan, billing, status, started_at, next_payment_at) VALUES (?, ?, ?, 'active', ?, ?)`
      )
        .bind(id, plan, isPaid ? billing : null, now, nextPay)
        .run();
    }
  } catch (e) {
    console.error('admin2 plan:', e);
    return fail(c, 'تعذر تغيير الخطة', 500);
  }
  if (!isPaid) await clampToFreeCap(env, id);

  await logAdmin(c, 'plan_change', 'user', id, target.username, `${sub ? sub.plan : 'free'} → ${plan}${isPaid ? ' (' + billing + ')' : ''}${stripeNote}`);
  return success(c, { message: 'تم تغيير الخطة' + stripeNote, plan, billing: isPaid ? billing : null, next_payment_at: nextPay });
});

/* ============================================================
   POST /users/:id/role — ترقية/إزالة مشرف
   ============================================================ */
admin2.post('/users/:id/role', async (c) => {
  const env = c.env;
  const me = c.get('user')!;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);
  const makeAdmin = body.admin === true;
  if (id === me.user_id && !makeAdmin) return fail(c, 'لا يمكنك إزالة صلاحياتك بنفسك', 400);

  const target = await one<any>(env, 'SELECT id, username FROM users WHERE id = ?', [id]);
  if (!target) return fail(c, 'المستخدم غير موجود', 404);
  await env.DB.prepare('UPDATE users SET is_admin = ?, updated_at = ? WHERE id = ?').bind(makeAdmin ? 1 : 0, nowISO(), id).run();
  await logAdmin(c, makeAdmin ? 'user_promote' : 'user_demote', 'user', id, target.username, null);
  return success(c, { message: makeAdmin ? 'تمت الترقية إلى مشرف' : 'أُزيلت صلاحيات المشرف', is_admin: makeAdmin });
});

/* ============================================================
   POST /users/bulk-delete — حذف مستخدم أو أكثر (الحسابات والمشاريع)
   ============================================================ */
admin2.post('/users/bulk-delete', async (c) => {
  const env = c.env;
  const me = c.get('user')!;
  const body = await jsonBody(c);
  const raw = body && Array.isArray(body.user_ids) ? body.user_ids : [];
  const ids = Array.from(new Set(raw.map((x: any) => parseIntSafe(x, 0)).filter((n: number) => n > 0 && n !== me.user_id))) as number[];
  if (!ids.length) return fail(c, 'لم تحدد مستخدمين (ولا يمكنك حذف نفسك)', 400);
  if (ids.length > 200) return fail(c, 'الحد الأقصى 200 مستخدم في المرة', 400);

  const ph = ids.map(() => '?').join(',');
  const users = await all<any>(env, `SELECT id, username, email, is_admin FROM users WHERE id IN (${ph})`, ids);

  let deleted = 0;
  const skipped: string[] = [];
  const done = new Set<number>();
  for (const u of users) {
    if (u.is_admin === 1) { skipped.push(`${u.username} (مشرف)`); continue; }
    try {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM project_files WHERE project_id IN (SELECT id FROM projects WHERE owner = ?)').bind(u.username),
        env.DB.prepare('DELETE FROM project_stats WHERE project_id IN (SELECT id FROM projects WHERE owner = ?)').bind(u.username),
        env.DB.prepare('DELETE FROM projects WHERE owner = ?').bind(u.username),
        env.DB.prepare('DELETE FROM preferences WHERE username = ?').bind(u.username),
        env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(u.email),
        env.DB.prepare('DELETE FROM users WHERE id = ?').bind(u.id),
      ]);
      done.add(u.id);
      deleted++;
    } catch (e: any) {
      skipped.push(`${u.username} (خطأ)`);
    }
  }
  if (done.size) await revokeSessionsFor(env, done);
  await logAdmin(c, 'user_bulk_delete', 'user', null, null, `حذف ${deleted} مستخدم` + (skipped.length ? ` · تخطي: ${skipped.join(', ')}` : ''));
  return success(c, { message: `تم حذف ${deleted} مستخدم` + (skipped.length ? ` — تم تخطي: ${skipped.join('، ')}` : ''), deleted, skipped });
});

/* ============================================================
   GET /projects — قائمة المشاريع
   ============================================================ */
admin2.get('/projects', async (c) => {
  const env = c.env;
  const search = str(c.req.query('search'), 80);
  const owner = str(c.req.query('owner'), 40);
  const filter = str(c.req.query('filter'), 20) || 'all';
  const sort = str(c.req.query('sort'), 20) || 'newest';
  const limit = clampInt(c.req.query('limit'), 1, 100, 25);
  const page = clampInt(c.req.query('page'), 1, 100000, 1);
  const offset = (page - 1) * limit;

  const where: string[] = [];
  const binds: any[] = [];
  if (search) {
    const like = `%${search.replace(/[%_]/g, '')}%`;
    where.push('(p.project_name LIKE ? OR p.project_identifier LIKE ? OR p.owner LIKE ?)');
    binds.push(like, like, like);
  }
  if (owner) { where.push('p.owner = ?'); binds.push(owner); }
  if (filter === 'banned') where.push('p.is_banned = 1');
  else if (filter === 'imported') where.push(`p.source = 'import'`);
  else if (filter === 'gift') where.push(`p.source = 'admin_gift'`);
  else if (filter === 'new') where.push(`p.created_at >= ${daysAgoSql(7)}`);

  const orderMap: Record<string, string> = {
    newest: 'p.id DESC', oldest: 'p.id ASC', name: 'p.project_name COLLATE NOCASE ASC',
    size: 'size_bytes DESC', files: 'files_count DESC', saved: 'p.last_saved_at DESC',
  };
  const orderBy = orderMap[sort] || orderMap.newest;
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  const total = await num(env, `SELECT COUNT(*) FROM projects p ${whereSql}`, binds);
  const rows = await all<any>(
    env,
    `SELECT p.id, p.project_name, p.project_description, p.project_identifier, p.owner, p.created_at, p.last_saved_at,
            p.is_banned, p.source, p.source_ext,
            (SELECT COUNT(*) FROM project_files f WHERE f.project_id = p.id) AS files_count,
            (SELECT COALESCE(SUM(LENGTH(f.file_content)),0) FROM project_files f WHERE f.project_id = p.id) AS size_bytes,
            ps.last_opened_at AS last_opened_at, ps.export_count AS export_count
     FROM projects p LEFT JOIN project_stats ps ON ps.project_id = p.id
     ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...binds, limit, offset]
  );
  return success(c, {
    projects: rows.map((p) => ({ ...p, is_banned: p.is_banned === 1, export_count: p.export_count || 0 })),
    total, page, limit, pages: Math.max(1, Math.ceil(total / limit)),
  });
});

/* ============================================================
   GET /projects/:id — تفاصيل مشروع + كل ملفاته
   ============================================================ */
admin2.get('/projects/:id', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const p = await one<any>(env, 'SELECT * FROM projects WHERE id = ?', [id]);
  if (!p) return fail(c, 'المشروع غير موجود', 404);

  const files = await all<any>(env, 'SELECT file_name, file_content, updated_at FROM project_files WHERE project_id = ? ORDER BY file_name', [id]);
  const stats = await one<any>(env, 'SELECT last_opened_at, last_exported_at, export_count, open_count FROM project_stats WHERE project_id = ?', [id]);
  const ownerRow = await one<any>(env, 'SELECT id, username, email FROM users WHERE username = ?', [p.owner]);
  const lastExport = await one<any>(
    env,
    `SELECT created_at, type, status FROM exports_log WHERE user_id = ? AND project_name = ? ORDER BY id DESC LIMIT 1`,
    [ownerRow ? ownerRow.id : -1, p.project_name]
  );
  const spent = await num(
    env,
    `SELECT COALESCE(SUM(-delta),0) FROM points_log WHERE reason IN ('spend_apk','spend_exe') AND details LIKE ?`,
    [`project: ${p.project_identifier}%`]
  );
  const buildsCount = await num(
    env,
    `SELECT COUNT(*) FROM exports_log WHERE user_id = ? AND project_name = ?`,
    [ownerRow ? ownerRow.id : -1, p.project_name]
  );

  return success(c, {
    project: { ...p, is_banned: p.is_banned === 1 },
    owner: ownerRow,
    files,
    stats: {
      last_opened_at: stats ? stats.last_opened_at : null,
      last_exported_at: stats ? stats.last_exported_at : (lastExport ? lastExport.created_at : null),
      export_count: stats && stats.export_count ? stats.export_count : buildsCount,
      open_count: stats ? stats.open_count : 0,
      points_spent: spent,
    },
    size_bytes: files.reduce((s, f) => s + String(f.file_content || '').length, 0),
  });
});

/* ============================================================
   POST /projects/:id/update — تعديل المعلومات والمالك والمعرف
   ============================================================ */
admin2.post('/projects/:id/update', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);

  const p = await one<any>(env, 'SELECT * FROM projects WHERE id = ?', [id]);
  if (!p) return fail(c, 'المشروع غير موجود', 404);

  const name = body.project_name !== undefined ? str(body.project_name, 80) : p.project_name;
  const desc = body.project_description !== undefined ? str(body.project_description, 400) : p.project_description;
  const identifier = body.project_identifier !== undefined ? str(body.project_identifier, 120) : p.project_identifier;
  const owner = body.owner !== undefined ? str(body.owner, 40) : p.owner;

  if (!name) return fail(c, 'اسم المشروع مطلوب', 400);
  if (!/^[A-Za-z0-9_\-\u0600-\u06FF]{2,120}$/.test(identifier)) return fail(c, 'المعرف غير صالح (حروف وأرقام و _ و - فقط)', 400);

  if (identifier !== p.project_identifier) {
    const dup = await one<any>(env, 'SELECT id FROM projects WHERE project_identifier = ? AND id != ?', [identifier, id]);
    if (dup) return fail(c, 'هذا المعرف مستخدم في مشروع آخر', 409);
  }
  if (owner !== p.owner) {
    const o = await one<any>(env, 'SELECT id FROM users WHERE username = ?', [owner]);
    if (!o) return fail(c, 'المالك الجديد غير موجود', 404);
  }

  await env.DB.prepare(
    'UPDATE projects SET project_name = ?, project_description = ?, project_identifier = ?, owner = ?, updated_at = ? WHERE id = ?'
  )
    .bind(name, desc, identifier, owner, nowISO(), id)
    .run();
  await logAdmin(c, 'project_update', 'project', id, identifier, owner !== p.owner ? `نقل الملكية: ${p.owner} → ${owner}` : null);
  return success(c, { message: 'تم تحديث المشروع' });
});

/* ============================================================
   ملفات المشروع (تعديل / حذف)
   ============================================================ */
admin2.post('/projects/:id/file', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);
  const fileName = str(body.file_name, 120);
  const content = String(body.content ?? '');
  if (!fileName || /[\\/]|\.\./.test(fileName)) return fail(c, 'اسم ملف غير صالح', 400);
  if (content.length > 5 * 1024 * 1024) return fail(c, 'الملف كبير (الحد 5 ميجابايت)', 413);

  const p = await one<any>(env, 'SELECT id, project_identifier FROM projects WHERE id = ?', [id]);
  if (!p) return fail(c, 'المشروع غير موجود', 404);
  const exists = await one<any>(env, 'SELECT id FROM project_files WHERE project_id = ? AND file_name = ?', [id, fileName]);
  if (exists) {
    await env.DB.prepare('UPDATE project_files SET file_content = ?, updated_at = ? WHERE id = ?').bind(content, nowISO(), exists.id).run();
  } else {
    await env.DB.prepare('INSERT INTO project_files (project_id, file_name, file_content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id, fileName, content, nowISO(), nowISO()).run();
  }
  await env.DB.prepare('UPDATE projects SET last_saved_at = ?, updated_at = ? WHERE id = ?').bind(nowISO(), nowISO(), id).run();
  await logAdmin(c, 'project_file_edit', 'project', id, p.project_identifier, fileName);
  return success(c, { message: 'تم حفظ الملف' });
});

admin2.post('/projects/:id/file-delete', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  const fileName = body ? str(body.file_name, 120) : '';
  if (id <= 0 || !fileName) return fail(c, 'بيانات غير صالحة', 400);
  await env.DB.prepare('DELETE FROM project_files WHERE project_id = ? AND file_name = ?').bind(id, fileName).run();
  await logAdmin(c, 'project_file_delete', 'project', id, null, fileName);
  return success(c, { message: 'تم حذف الملف' });
});

/* ============================================================
   حظر مشروع / حذف مشروع
   ============================================================ */
admin2.post('/projects/:id/ban', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const body = await jsonBody(c);
  if (id <= 0 || !body) return fail(c, 'بيانات غير صالحة', 400);
  const banned = body.banned === true;
  const reason = str(body.reason, 300);
  const p = await one<any>(env, 'SELECT id, project_identifier FROM projects WHERE id = ?', [id]);
  if (!p) return fail(c, 'المشروع غير موجود', 404);
  try {
    await env.DB.prepare('UPDATE projects SET is_banned = ?, ban_reason = ? WHERE id = ?').bind(banned ? 1 : 0, banned ? (reason || null) : null, id).run();
  } catch {
    return fail(c, 'نفّذ migration رقم 0009 أولاً', 500, { code: 'migration_required' });
  }
  await logAdmin(c, banned ? 'project_ban' : 'project_unban', 'project', id, p.project_identifier, reason || null);
  return success(c, { message: banned ? 'تم حظر المشروع' : 'رُفع الحظر عن المشروع', is_banned: banned });
});

admin2.post('/projects/:id/delete', async (c) => {
  const env = c.env;
  const id = parseIntSafe(c.req.param('id'), 0);
  const p = await one<any>(env, 'SELECT id, project_identifier, owner FROM projects WHERE id = ?', [id]);
  if (!p) return fail(c, 'المشروع غير موجود', 404);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM project_files WHERE project_id = ?').bind(id),
    env.DB.prepare('DELETE FROM project_stats WHERE project_id = ?').bind(id),
    env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id),
  ]);
  await logAdmin(c, 'project_delete', 'project', id, p.project_identifier, `المالك: ${p.owner}`);
  return success(c, { message: 'تم حذف المشروع' });
});

/* ============================================================
   POST /projects/group-create — إنشاء مشروع وتوزيع نسخة لكل مستخدم مختار
   ============================================================ */
admin2.post('/projects/group-create', async (c) => {
  const env = c.env;
  const me = c.get('user')!;
  const body = await jsonBody(c);
  if (!body) return fail(c, 'بيانات غير صالحة', 400);

  const name = str(body.project_name, 80);
  const desc = str(body.project_description, 400);
  const notify = body.notify !== false;
  const files: Record<string, string> = {};
  if (body.files && typeof body.files === 'object') {
    for (const k of Object.keys(body.files)) {
      const fn = str(k, 120);
      if (!fn || /[\\/]|\.\./.test(fn)) continue;
      const content = String(body.files[k] ?? '');
      if (content.length > 5 * 1024 * 1024) return fail(c, `الملف ${fn} كبير جداً`, 413);
      files[fn] = content;
    }
  }
  const ids = Array.from(new Set((Array.isArray(body.user_ids) ? body.user_ids : []).map((x: any) => parseIntSafe(x, 0)).filter((n: number) => n > 0))) as number[];

  if (!name) return fail(c, 'اسم المشروع مطلوب', 400);
  if (!Object.keys(files).length) return fail(c, 'أضف ملفاً واحداً على الأقل', 400);
  if (!ids.length) return fail(c, 'اختر مستخدماً واحداً على الأقل', 400);
  if (ids.length > 500) return fail(c, 'الحد الأقصى 500 مستخدم', 400);

  const ph = ids.map(() => '?').join(',');
  const users = await all<any>(env, `SELECT id, username FROM users WHERE id IN (${ph})`, ids);
  const slug = name.toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '_').replace(/^_+|_+$/g, '').substring(0, 30) || 'project';

  let created = 0;
  const failed: string[] = [];
  const groupId = crypto.randomUUID();

  for (const u of users) {
    try {
      let identifier = '';
      for (let t = 0; t < 5; t++) {
        const cand = `${slug}_${crypto.randomUUID().replace(/-/g, '').substring(0, 8)}`;
        const dup = await one<any>(env, 'SELECT id FROM projects WHERE project_identifier = ?', [cand]);
        if (!dup) { identifier = cand; break; }
      }
      if (!identifier) throw new Error('identifier');

      const r = await env.DB.prepare(
        `INSERT INTO projects (project_name, project_description, project_identifier, owner, source, created_at, updated_at, last_saved_at)
         VALUES (?, ?, ?, ?, 'admin_gift', ?, ?, ?)`
      )
        .bind(name, desc, identifier, u.username, nowISO(), nowISO(), nowISO())
        .run();
      const pid = r.meta.last_row_id as number;
      for (const fn of Object.keys(files)) {
        await env.DB.prepare('INSERT INTO project_files (project_id, file_name, file_content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
          .bind(pid, fn, files[fn], nowISO(), nowISO()).run();
      }
      try { await env.DB.prepare('INSERT INTO project_stats (project_id, created_at, updated_at) VALUES (?, ?, ?)').bind(pid, nowISO(), nowISO()).run(); } catch {}

      if (notify) {
        try {
          await env.DB.prepare(
            `INSERT INTO admin_notifications (message_group_id, recipient_user_id, sender_user_id, title, body, icon, delivery_type, created_at)
             VALUES (?, ?, ?, ?, ?, 'gift', 'notification', ?)`
          )
            .bind(groupId, u.id, me.user_id, 'وصلك مشروع جديد', `أضفنا إلى حسابك المشروع "${name}". تجده في صفحة المشاريع ويمكنك تعديله كما تشاء.`, nowISO())
            .run();
        } catch {}
      }
      created++;
    } catch (e) {
      failed.push(u.username);
    }
  }
  await logAdmin(c, 'project_group_create', 'project', null, name, `نسخ: ${created} · فشل: ${failed.length}`);
  return success(c, { message: `تم إنشاء ${created} نسخة` + (failed.length ? ` — فشل: ${failed.join('، ')}` : ''), created, failed });
});

/* ============================================================
   GET /plans/summary — الخطط والنقاط والمدفوعات
   ============================================================ */
admin2.get('/plans/summary', async (c) => {
  const env = c.env;
  const planRows = await all<{ plan: string; n: number }>(
    env,
    `SELECT ${EFFECTIVE_PLAN_SQL} AS plan, COUNT(*) AS n FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id GROUP BY plan`
  );
  const counts: Record<string, number> = { free: 0, pro: 0, business: 0 };
  planRows.forEach((r) => { counts[r.plan] = r.n; });

  const billingRows = await all<{ plan: string; billing: string; n: number }>(
    env,
    `SELECT plan, billing, COUNT(*) AS n FROM subscriptions WHERE status = 'active' AND plan IN ('pro','business') GROUP BY plan, billing`
  );
  const payments = await all(
    env,
    `SELECT p.id, p.user_id, u.username, p.plan, p.billing, p.amount_cents, p.currency, p.status, p.paid_at, p.created_at
     FROM payments p LEFT JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 30`
  );
  const builds = await all(
    env,
    `SELECT e.id, e.user_id, u.username, e.project_name, e.type, e.status, e.created_at
     FROM exports_log e LEFT JOIN users u ON u.id = e.user_id WHERE e.type IN ('apk','exe') ORDER BY e.id DESC LIMIT 30`
  );
  const pointsLog = await all(
    env,
    `SELECT l.id, l.user_id, u.username, l.delta, l.reason, l.balance_after, l.created_at
     FROM points_log l LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 30`
  );

  const revenueMonth = await num(env, `SELECT COALESCE(SUM(amount_cents),0) FROM payments WHERE status = 'succeeded' AND created_at >= ${daysAgoSql(30)}`);
  const revenueTotal = await num(env, `SELECT COALESCE(SUM(amount_cents),0) FROM payments WHERE status = 'succeeded'`);
  const refunded = await num(env, `SELECT COALESCE(SUM(amount_cents),0) FROM payments WHERE status = 'refunded'`);
  const gold = await num(env, 'SELECT COALESCE(SUM(gold),0) FROM user_points');
  const spentWeek = await num(env, `SELECT COALESCE(SUM(-delta),0) FROM points_log WHERE reason IN ('spend_apk','spend_exe') AND created_at >= ${daysAgoSql(7)}`);

  return success(c, {
    rules: PLAN_POINTS,
    costs: { apk: 1, exe: 2, html: 0 },
    counts,
    billing: billingRows,
    revenue_month_cents: revenueMonth,
    revenue_total_cents: revenueTotal,
    refunded_cents: refunded,
    gold_circulating: gold,
    points_spent_week: spentWeek,
    payments,
    builds,
    points_log: pointsLog,
  });
});

/* ============================================================
   POST /notify — إشعار عادي أو منبثق (popup)
   target: 'users' (user_ids) | 'plan' (free/pro/business) | 'all'
   ============================================================ */
admin2.post('/notify', async (c) => {
  const env = c.env;
  const me = c.get('user')!;
  const body = await jsonBody(c);
  if (!body) return fail(c, 'بيانات غير صالحة', 400);

  const title = str(body.title, 200);
  const text = str(body.body, 5000);
  const icon = str(body.icon, 30) || 'bell';
  const delivery = body.delivery_type === 'popup' ? 'popup' : 'notification';
  const actionLabel = str(body.action_label, 100) || null;
  let actionUrl = str(body.action_url, 500) || null;
  if (actionUrl && !/^(\/|https:\/\/)/.test(actionUrl)) actionUrl = null; // روابط داخلية أو https فقط
  const target = String(body.target || 'users');
  if (!title || !text) return fail(c, 'العنوان والنص مطلوبان', 400);

  let ids: number[] = [];
  if (target === 'all') {
    ids = (await all<any>(env, 'SELECT id FROM users LIMIT 10000')).map((r) => r.id);
  } else if (target === 'plan') {
    const plan = String(body.plan || '');
    if (!['free', 'pro', 'business'].includes(plan)) return fail(c, 'خطة غير صالحة', 400);
    ids = (await all<any>(env, `SELECT u.id FROM users u LEFT JOIN subscriptions s ON s.user_id = u.id WHERE (${EFFECTIVE_PLAN_SQL}) = ? LIMIT 10000`, [plan])).map((r) => r.id);
  } else {
    ids = (Array.isArray(body.user_ids) ? body.user_ids : []).map((x: any) => parseIntSafe(x, 0)).filter((n: number) => n > 0);
  }
  ids = Array.from(new Set(ids));
  if (!ids.length) return fail(c, 'لا يوجد مستلمون', 400);

  const groupId = crypto.randomUUID();
  let sent = 0;
  const stmt = env.DB.prepare(
    `INSERT INTO admin_notifications
     (message_group_id, recipient_user_id, sender_user_id, title, body, icon, action_label, action_url, action_color, delivery_type, popup_style, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'primary', ?, ?, ?)`
  );
  for (const rid of ids) {
    try {
      await stmt.bind(groupId, rid, me.user_id, title, text, icon, actionLabel, actionUrl, delivery, delivery === 'popup' ? 'primary' : null, nowISO()).run();
      sent++;
    } catch (e) {
      console.error('admin2 notify:', e);
    }
  }
  await logAdmin(c, 'notification_send', 'notification', null, groupId, `${delivery} → ${sent} مستخدم`);
  return success(c, { message: `تم الإرسال إلى ${sent} مستخدم`, sent });
});

export default admin2;