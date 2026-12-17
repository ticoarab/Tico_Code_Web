/**
 * src/middleware/auth.ts
 * Auth middleware — يضبط c.get('user') و c.get('subscription')
 */
import type { Context, Next } from 'hono';
import type { Env } from '../types';
import { verifyJWT, type JWTPayload } from '../lib/jwt';
import { getCookie } from '../lib/cookies';
import { fail } from '../lib/errors';

export const SESSION_COOKIE = 'tico_session';

export interface AuthUser {
  user_id: number;
  username: string;
  email: string;
  session_id: string;
}

/**
 * يقرأ الجلسة من الكوكيز ويضبط c.set('user', ...) — لا يمنع الطلب إن لم يكن مسجلاً.
 */
export async function authMiddleware(
  c: Context<{ Bindings: Env; Variables: { user: AuthUser | null } }>,
  next: Next
): Promise<Response | void> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) {
    c.set('user', null);
    return next();
  }

  const secret = c.env.JWT_SECRET;
  if (!secret) {
    c.set('user', null);
    return next();
  }

  const payload: JWTPayload | null = await verifyJWT(token, secret);
  if (!payload) {
    c.set('user', null);
    return next();
  }

  // Verify session exists in KV (revocation support)
  try {
    const sessionKey = `session:${payload.session_id}`;
    const sessionData = await c.env.KV.get(sessionKey);
    if (!sessionData) {
      c.set('user', null);
      return next();
    }
  } catch {
    // KV unavailable — fail closed (don't trust JWT alone)
    c.set('user', null);
    return next();
  }

  c.set('user', {
    user_id: payload.user_id,
    username: payload.username,
    email: payload.email,
    session_id: payload.session_id,
  });

  return next();
}

/**
 * ✅ أمني: تطبيق الحظر على مستوى الخادم (كان يُطبَّق في الواجهة فقط).
 * المستخدم المحظور يُسمح له فقط بالمسارات التي تسمح بها إعدادات الحظر.
 */
interface ActiveBan {
  reason: string | null;
  allow_logout: boolean;
  allow_delete: boolean;
  allow_export: boolean;
}

async function getActiveBan(env: Env, userId: number): Promise<ActiveBan | null> {
  try {
    const row = await env.DB.prepare(
      `SELECT reason, banned_until, ban_allow_logout, ban_allow_delete_account, ban_allow_export
       FROM admin_bans WHERE user_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1`
    )
      .bind(userId)
      .first<any>();
    if (!row) return null;
    if (row.banned_until && row.banned_until <= Math.floor(Date.now() / 1000)) return null;
    return {
      reason: row.reason || null,
      allow_logout: row.ban_allow_logout === 1,
      allow_delete: row.ban_allow_delete_account === 1,
      allow_export: row.ban_allow_export === 1,
    };
  } catch {
    return null; // لا نكسر الخدمة إذا تعذّر فحص الحظر
  }
}

const BAN_ALWAYS_ALLOWED = [
  '/api/check-session',
  '/api/check-active-ban',
  '/api/get-preferences',
  '/api/user-notifications',
];
const BAN_EXPORT_PATHS = ['/api/export-project', '/api/export-my-projects', '/api/exports/log', '/api/exports/'];

function pathAllowedForBan(path: string, ban: ActiveBan): boolean {
  if (BAN_ALWAYS_ALLOWED.includes(path)) return true;
  if (path === '/api/logout') return ban.allow_logout;
  if (path === '/api/update-user') return ban.allow_delete;
  if (ban.allow_export && BAN_EXPORT_PATHS.some((p) => path === p || path.startsWith(p))) return true;
  return false;
}

/**
 * يحمي المسار — يجب أن يكون المستخدم مسجلاً (وغير محظور إلا للمسارات المسموحة).
 */
export async function requireAuth(
  c: Context<{ Bindings: Env; Variables: { user: AuthUser | null } }>,
  next: Next
): Promise<Response | void> {
  const user = c.get('user');
  if (!user) {
    return fail(c, 'يجب تسجيل الدخول أولاً', 401, { code: 'not_authenticated' });
  }

  const ban = await getActiveBan(c.env, user.user_id);
  if (ban && !pathAllowedForBan(c.req.path, ban)) {
    return fail(c, 'حسابك محظور من قبل الإدارة', 403, { code: 'account_banned', reason: ban.reason });
  }

  return next();
}

/**
 * يحمي المسار — يجب أن يكون المستخدم مشرفاً.
 */
export async function requireAdmin(
  c: Context<{ Bindings: Env; Variables: { user: AuthUser | null } }>,
  next: Next
): Promise<Response | void> {
  const user = c.get('user');
  if (!user) {
    return fail(c, 'يجب تسجيل الدخول أولاً', 401, { code: 'not_authenticated' });
  }

  try {
    const row = await c.env.DB.prepare('SELECT is_admin FROM users WHERE id = ?')
      .bind(user.user_id)
      .first<{ is_admin: number }>();

    if (!row || row.is_admin !== 1) {
      return fail(c, 'غير مصرح — هذه المنطقة للمشرفين فقط', 403, { code: 'not_admin' });
    }
  } catch (e) {
    console.error('requireAdmin DB error:', e);
    return fail(c, 'خطأ في التحقق من الصلاحيات', 500, { code: 'server_error' });
  }

  return next();
}