/**
 * src/routes/user.ts
 * تحديث بيانات المستخدم + التفضيلات + النشاط + حذف الحساب + الإشعارات
 * NOW INCLUDES:
 *  - numberFormat preference
 *  - reason tracking on account deletion
 *  - Stripe subscription cancellation on deletion (Pro/Business)
 *  - /check-active-ban endpoint (was missing → bans never blocked access)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { hashPassword, verifyPassword, isLegacyHash } from '../lib/password';
import { signJWT } from '../lib/jwt';
import { setCookie, clearCookie, getCookie } from '../lib/cookies';
import {
  isValidEmail,
  isValidUsername,
  isValidPassword,
  getUsernameValidationMessage,
  PASSWORD_MIN_LENGTH,
} from '../lib/validators';
import { getClientIP, getUserAgent, nowISO, generateSessionId } from '../lib/helpers';
import { requireAuth, SESSION_COOKIE, type AuthUser } from '../middleware/auth';
import { cancelStripeSubscription } from '../lib/stripe';
import { getLockStatus, recordFailure, clearFailures } from '../lib/account-security';
import {
  sendEmail,
  buildPasswordChangedEmail,
  buildUsernameChangedEmail,
  buildSessionTerminatedEmail,
} from '../lib/email';

type UserContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const userRoutes = new Hono<UserContext>();

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

const DEFAULT_PREFERENCES = {
  theme: 'system',
  numberFormat: 'western',
  fontSize: 16,
  autoSave: true,
  saveInterval: 60,
  saveMode: 'unspecified',
  autoSaveNotify: true,
  redirectBehavior: 'landing',
  time: { seconds: 0, unit: 'seconds' },
};

const ALLOWED_PREF_KEYS = [
  'theme',
  'numberFormat',
  'fontSize',
  'autoSave',
  'saveInterval',
  'saveMode',
  'autoSaveNotify',
  'redirectBehavior',
  'time',
];

async function createSession(
  c: any,
  userId: number,
  username: string,
  email: string
): Promise<string> {
  const sessionId = generateSessionId();
  await c.env.KV.put(
    `session:${sessionId}`,
    JSON.stringify({ user_id: userId, username, email, created_at: Date.now() }),
    { expirationTtl: SESSION_TTL_SECONDS }
  );
  return sessionId;
}

async function revokeAllUserSessions(c: any, userId: number): Promise<number> {
  let deleted = 0;
  try {
    let cursor: string | undefined = undefined;
    for (let i = 0; i < 10; i++) {
      const list = await c.env.KV.list({ prefix: 'session:', cursor });
      for (const key of list.keys) {
        try {
          const raw = await c.env.KV.get(key.name, 'json');
          if (raw && (raw as any).user_id === userId) {
            await c.env.KV.delete(key.name);
            deleted++;
          }
        } catch {}
      }
      if (list.list_complete) break;
      cursor = (list as any).cursor;
      if (!cursor) break;
    }
  } catch (e) {
    console.error('revokeAllUserSessions:', e);
  }
  return deleted;
}

async function setSessionCookie(c: any, userId: number, username: string, email: string): Promise<void> {
  const sessionId = await createSession(c, userId, username, email);
  const token = await signJWT(
    { user_id: userId, username, email, session_id: sessionId },
    c.env.JWT_SECRET,
    SESSION_TTL_SECONDS
  );
  setCookie(c, SESSION_COOKIE, token, {
    maxAge: SESSION_TTL_SECONDS,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  });
}

function sanitizePreferences(input: any): Record<string, any> {
  const clean: Record<string, any> = {};
  if (!input || typeof input !== 'object') return clean;

  for (const key of ALLOWED_PREF_KEYS) {
    if (!(key in input)) continue;
    const val = input[key];

    if (key === 'theme') {
      if (typeof val === 'string' && ['system', 'light', 'dark'].includes(val)) {
        clean.theme = val;
      }
    } else if (key === 'numberFormat') {
      if (typeof val === 'string' && ['western', 'arabic'].includes(val)) {
        clean.numberFormat = val;
      }
    } else if (key === 'fontSize') {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n >= 12 && n <= 28) clean.fontSize = n;
    } else if (key === 'autoSave') {
      clean.autoSave = !!val;
    } else if (key === 'saveInterval') {
      const n = parseInt(val, 10);
      if (Number.isFinite(n) && n >= 5 && n <= 7200) clean.saveInterval = n;
    } else if (key === 'saveMode') {
      if (typeof val === 'string' && ['current', 'all', 'unspecified'].includes(val)) {
        clean.saveMode = val;
      }
    } else if (key === 'autoSaveNotify') {
      clean.autoSaveNotify = !!val;
    } else if (key === 'redirectBehavior') {
      if (typeof val === 'string' && ['landing', 'dashboard'].includes(val)) {
        clean.redirectBehavior = val;
      }
    } else if (key === 'time') {
      if (val && typeof val === 'object') {
        const seconds = parseInt(val.seconds, 10);
        if (Number.isFinite(seconds) && seconds >= 0) {
          clean.time = { seconds, unit: 'seconds' };
        }
      }
    }
  }

  return clean;
}

/* ============================================================
   POST /api/update-user
   ============================================================ */
userRoutes.post('/update-user', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const action = String(body.action || '').trim();
  const currentPassword = String(body.current_password || '');

  if (!action) return fail(c, 'action مطلوب', 400);
  if (!currentPassword) return fail(c, 'كلمة المرور الحالية مطلوبة', 400, { code: 'password_required' });

  let dbUser: any;
  try {
    dbUser = await c.env.DB.prepare(
      'SELECT id, username, email, password_hash FROM users WHERE id = ? LIMIT 1'
    )
      .bind(me.user_id)
      .first<any>();
    if (!dbUser) return fail(c, 'المستخدم غير موجود', 404);
  } catch (e: any) {
    console.error('user fetch:', e);
    return fail(c, 'خطأ في الخادم', 500);
  }

  if (isLegacyHash(dbUser.password_hash)) {
    return fail(c, 'كلمة المرور بحاجة لإعادة تعيين. تواصل مع الدعم.', 401, {
      code: 'legacy_password_reset_required',
    });
  }

  // ✅ أمني: الحظر التصاعدي عند كلمة المرور الخاطئة (كان التخمين هنا بلا أي حد)
  const lockNow = await getLockStatus(c.env, me.user_id);
  if (lockNow.locked) {
    return fail(c, 'تم إيقاف المحاولات مؤقتاً بسبب كلمة مرور خاطئة', 429, {
      code: 'account_locked',
      retry_after: lockNow.retry_after,
      blocked_until: lockNow.blocked_until,
      level: lockNow.level,
    });
  }

  const pepper = c.env.PASSWORD_PEPPER || '';
  let verify: { ok: boolean };
  try {
    verify = await verifyPassword(currentPassword, dbUser.password_hash, pepper);
  } catch (e: any) {
    console.error('verifyPassword:', e);
    return fail(c, 'خطأ في التحقق', 500);
  }
  if (!verify.ok) {
    const fr = await recordFailure(c.env, me.user_id);
    if (fr.final) {
      try {
        if (me.session_id) await c.env.KV.delete(`session:${me.session_id}`);
      } catch {}
      clearCookie(c, SESSION_COOKIE, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' });
      try {
        c.executionCtx.waitUntil(
          sendEmail(c.env, { to: dbUser.email, ...buildSessionTerminatedEmail(dbUser.username) })
        );
      } catch {}
      return fail(c, 'أنهينا جلستك لأسباب أمنية بعد محاولات خاطئة كثيرة. سجّل الدخول من جديد.', 401, {
        code: 'session_terminated',
      });
    }
    if (fr.locked) {
      return fail(c, 'تم إيقاف المحاولات مؤقتاً بسبب كلمة مرور خاطئة', 429, {
        code: 'account_locked',
        retry_after: fr.retry_after,
        blocked_until: fr.blocked_until,
        level: fr.level,
      });
    }
    return fail(c, 'كلمة المرور الحالية غير صحيحة', 401, {
      code: 'wrong_password',
      attempts_left: fr.attempts_left,
      level: fr.level,
    });
  }
  await clearFailures(c.env, me.user_id);

  /* ---------- update_username ---------- */
  if (action === 'update_username') {
    const newUsername = String(body.new_username || '').trim();

    if (!newUsername) return fail(c, 'اسم المستخدم الجديد مطلوب', 400);
    if (!isValidUsername(newUsername)) {
      return fail(c, getUsernameValidationMessage(newUsername), 400);
    }
    if (newUsername === dbUser.username) {
      return fail(c, 'اسم المستخدم الجديد مطابق للحالي', 400);
    }

    try {
      const inUsers = await c.env.DB.prepare(
        'SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1'
      )
        .bind(newUsername, dbUser.id)
        .first();
      if (inUsers) return fail(c, 'اسم المستخدم مستخدم بالفعل', 409, { code: 'username_taken' });

      const inProjects = await c.env.DB.prepare(
        'SELECT id FROM projects WHERE owner = ? LIMIT 1'
      )
        .bind(newUsername)
        .first();
      if (inProjects) {
        return fail(c, 'اسم المستخدم مستخدم كمالك لمشاريع موجودة', 409, {
          code: 'username_taken_projects',
        });
      }
    } catch (e: any) {
      console.error('username uniqueness:', e);
      return fail(c, 'خطأ في التحقق', 500);
    }

    const oldUsername = dbUser.username;

    try {
      await c.env.DB.prepare('UPDATE users SET username = ?, updated_at = ? WHERE id = ?')
        .bind(newUsername, nowISO(), dbUser.id)
        .run();
      await c.env.DB.prepare('UPDATE projects SET owner = ? WHERE owner = ?')
        .bind(newUsername, oldUsername)
        .run();
      await c.env.DB.prepare('UPDATE preferences SET username = ? WHERE username = ?')
        .bind(newUsername, oldUsername)
        .run();
    } catch (e: any) {
      console.error('update_username:', e);
      return fail(c, 'تعذر تحديث اسم المستخدم', 500);
    }

    try {
      const oldSessionId = me.session_id;
      if (oldSessionId) await c.env.KV.delete(`session:${oldSessionId}`);
    } catch {}

    await setSessionCookie(c, dbUser.id, newUsername, dbUser.email);

    try {
      await c.env.DB.prepare(
        'INSERT INTO user_activity_log (user_id, action, details, ip_address, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
        .bind(
          dbUser.id,
          'username_changed',
          JSON.stringify({ from: oldUsername, to: newUsername }),
          getClientIP(c),
          getUserAgent(c),
          nowISO()
        )
        .run();
    } catch {}

    try {
      c.executionCtx.waitUntil(
        sendEmail(c.env, { to: dbUser.email, ...buildUsernameChangedEmail(oldUsername, newUsername) })
      );
    } catch {}

    return success(c, {
      message: 'تم تحديث اسم المستخدم بنجاح',
      user: { username: newUsername, email: dbUser.email },
    });
  }

  /* ---------- update_email ----------
     ✅ أمني: تغيير البريد لا يتم إلا عبر /api/account/email/* (تحقق بالرمز من البريد الجديد) */
  if (action === 'update_email') {
    return fail(c, 'غيّر البريد من نافذة "تغيير البريد الإلكتروني" (يتطلب تأكيد البريد الجديد برمز)', 400, {
      code: 'use_email_flow',
    });
  }

  /* ---------- update_password ---------- */
  if (action === 'update_password') {
    const newPassword = String(body.new_password || '');
    const confirmPassword = String(body.confirm_password || '');

    if (!newPassword) return fail(c, 'كلمة المرور الجديدة مطلوبة', 400);
    if (newPassword !== confirmPassword) return fail(c, 'كلمتا المرور غير متطابقتين', 400);
    const pwdCheck = isValidPassword(newPassword);
    if (!pwdCheck.valid) return fail(c, pwdCheck.message || 'كلمة المرور غير صالحة', 400);
    if (newPassword.length > 100) return fail(c, 'كلمة المرور طويلة جداً (حد 100 حرف)', 400);

    const isSame = await verifyPassword(newPassword, dbUser.password_hash, pepper);
    if (isSame.ok) return fail(c, 'كلمة المرور الجديدة مطابقة للحالية', 400);

    let newHash: string;
    try {
      newHash = await hashPassword(newPassword, pepper);
    } catch (e: any) {
      console.error('hashPassword:', e);
      return fail(c, 'خطأ في تشفير كلمة المرور', 500);
    }

    try {
      await c.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .bind(newHash, nowISO(), dbUser.id)
        .run();
    } catch (e: any) {
      console.error('update_password:', e);
      return fail(c, 'تعذر تحديث كلمة المرور', 500);
    }

    const revoked = await revokeAllUserSessions(c, dbUser.id);
    await setSessionCookie(c, dbUser.id, dbUser.username, dbUser.email);

    try {
      await c.env.DB.prepare(
        'INSERT INTO user_activity_log (user_id, action, details, ip_address, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
        .bind(
          dbUser.id,
          'password_changed',
          JSON.stringify({ sessions_revoked: revoked }),
          getClientIP(c),
          getUserAgent(c),
          nowISO()
        )
        .run();
    } catch {}

    try {
      c.executionCtx.waitUntil(
        sendEmail(c.env, { to: dbUser.email, ...buildPasswordChangedEmail(dbUser.username) })
      );
    } catch {}

    return success(c, {
      message: 'تم تغيير كلمة المرور بنجاح',
      sessions_revoked: revoked,
    });
  }

  /* ---------- delete_account ---------- */
  if (action === 'delete_account') {
    const confirmation = String(body.confirmation || '').trim().toUpperCase();
    if (confirmation !== 'DELETE') {
      return fail(c, 'يجب كتابة DELETE للتأكيد', 400, { code: 'confirmation_required' });
    }

    const userId = dbUser.id;
    const username = dbUser.username;
    const email = dbUser.email;

    // ✅ جديد: حفظ سبب الحذف + فحص الاشتراك
    const reason = String(body.reason || 'unspecified').substring(0, 50);
    const reasonDetail = body.reason_detail ? String(body.reason_detail).substring(0, 500) : null;

    let hadActiveSub = 0;
    let currentPlan = 'free';
    let stripeSubId: string | null = null;
    try {
      const subRow = await c.env.DB.prepare(
        'SELECT plan, status, stripe_subscription_id FROM subscriptions WHERE user_id = ? LIMIT 1'
      ).bind(userId).first<{ plan: string; status: string; stripe_subscription_id: string | null }>();
      if (subRow) {
        currentPlan = subRow.plan || 'free';
        if (subRow.status === 'active') hadActiveSub = 1;
        stripeSubId = subRow.stripe_subscription_id;
      }
    } catch (e) {
      console.error('fetch sub before delete:', e);
    }

    // ✅ جديد: إلغاء اشتراك Stripe قبل حذف DB (حرج للسلامة المالية)
    let stripeCancelStatus = 'skipped';
    if (stripeSubId && (currentPlan === 'pro' || currentPlan === 'business')) {
      try {
        const stripeRes = await cancelStripeSubscription(c.env.STRIPE_SECRET_KEY, stripeSubId);
        if (stripeRes.ok) {
          stripeCancelStatus = 'cancelled';
          console.log(`Stripe subscription ${stripeSubId} cancelled for user ${userId}`);
        } else if (stripeRes.skipped) {
          stripeCancelStatus = 'skipped:' + (stripeRes.reason || 'unknown');
          console.warn(`Stripe cancel skipped for user ${userId}:`, stripeRes.reason);
        } else {
          stripeCancelStatus = 'failed';
          console.error(`Stripe cancel FAILED for user ${userId}:`, stripeRes.error);
          // لا نمنع الحذف — لكن نسجل الخطورة
        }
      } catch (e) {
        stripeCancelStatus = 'error';
        console.error('Stripe cancel exception:', e);
      }
    }

    // ✅ جديد: تسجيل سبب الحذف قبل الحذف
    try {
      await c.env.DB.prepare(
        `INSERT INTO account_deletions
         (user_id, username, email, plan, had_active_subscription, reason, reason_detail, ip_address, user_agent, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        userId, username, email, currentPlan, hadActiveSub, reason, reasonDetail,
        getClientIP(c), getUserAgent(c), nowISO()
      ).run();
    } catch (e) {
      console.error('log account_deletion:', e);
    }

    try {
      await c.env.DB.prepare(
        'DELETE FROM project_files WHERE project_id IN (SELECT id FROM projects WHERE owner = ?)'
      )
        .bind(username)
        .run();
      await c.env.DB.prepare('DELETE FROM project_stats WHERE project_id IN (SELECT id FROM projects WHERE owner = ?)')
        .bind(username)
        .run();
      await c.env.DB.prepare('DELETE FROM projects WHERE owner = ?').bind(username).run();
      await c.env.DB.prepare('DELETE FROM preferences WHERE username = ?').bind(username).run();
      await c.env.DB.prepare('DELETE FROM subscriptions WHERE user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM payments WHERE user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM user_stats WHERE user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM user_activity_log WHERE user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM remember_tokens WHERE user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM admin_bans WHERE user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM admin_notifications WHERE recipient_user_id = ?').bind(userId).run();
      await c.env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(email).run();
      await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(userId).run();
    } catch (e: any) {
      console.error('delete_account:', e);
      return fail(c, 'تعذر حذف الحساب', 500);
    }

    await revokeAllUserSessions(c, userId);

    clearCookie(c, SESSION_COOKIE, {
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    });

    return success(c, {
      message: 'تم حذف حسابك وجميع بياناتك بنجاح',
      stripe_cancel: stripeCancelStatus,
    });
  }

  return fail(c, 'action غير معروف', 400, { code: 'unknown_action' });
});

/* ============================================================
   ✅ جديد: GET /api/check-active-ban
   كان مفقوداً — الحظر كان لا يعمل في الواجهة
   ============================================================ */
userRoutes.get('/check-active-ban', requireAuth, async (c) => {
  const me = c.get('user')!;

  try {
    const ban = await c.env.DB.prepare(
      `SELECT id, reason, message, popup_color, banned_until,
              ban_allow_logout, ban_allow_delete_account, ban_allow_export, ban_allow_contact,
              created_at
       FROM admin_bans
       WHERE user_id = ? AND is_active = 1
       ORDER BY id DESC LIMIT 1`
    ).bind(me.user_id).first<any>();

    if (!ban) {
      return success(c, { banned: false });
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const remaining = ban.banned_until ? Math.max(0, ban.banned_until - nowSec) : null;

    if (ban.banned_until && remaining <= 0) {
      await c.env.DB.prepare(
        'UPDATE admin_bans SET is_active = 0, lifted_at = ? WHERE id = ?'
      ).bind(nowISO(), ban.id).run();
      return success(c, { banned: false, expired: true });
    }

    return success(c, {
      banned: true,
      ban_id: ban.id,
      reason: ban.reason,
      message: ban.message,
      popup_color: ban.popup_color,
      banned_until: ban.banned_until,
      remaining,
      is_permanent: ban.banned_until === null,
      permissions: {
        can_logout: ban.ban_allow_logout === 1,
        can_delete_account: ban.ban_allow_delete_account === 1,
        can_export: ban.ban_allow_export === 1,
        can_contact: ban.ban_allow_contact === 1,
      },
    });
  } catch (e: any) {
    console.error('check-active-ban:', e);
    return fail(c, 'تعذر التحقق من الحظر', 500);
  }
});

/* ============================================================
   GET /api/get-preferences
   ============================================================ */
userRoutes.get('/get-preferences', requireAuth, async (c) => {
  const me = c.get('user')!;

  try {
    const row = await c.env.DB.prepare(
      'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(me.username)
      .first<{ preferences: string }>();

    if (!row) return success(c, { preferences: DEFAULT_PREFERENCES, default: true });

    let prefs: any = {};
    try {
      prefs = JSON.parse(row.preferences);
    } catch {}

    if (!prefs || typeof prefs !== 'object') prefs = {};
    if (!prefs.saveMode) prefs.saveMode = 'unspecified';
    if (!prefs.redirectBehavior) prefs.redirectBehavior = 'landing';
    if (!prefs.time) prefs.time = { seconds: 0, unit: 'seconds' };
    if (!prefs.numberFormat) prefs.numberFormat = 'western';

    return success(c, { preferences: prefs });
  } catch (e: any) {
    console.error('get-preferences:', e);
    return fail(c, 'تعذر جلب التفضيلات', 500);
  }
});

/* ============================================================
   POST /api/update-preferences
   ============================================================ */
userRoutes.post('/update-preferences', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const incoming = body.preferences;
  if (!incoming || typeof incoming !== 'object') {
    return fail(c, 'التفضيلات غير صالحة', 400);
  }

  let existing: any = {};
  try {
    const row = await c.env.DB.prepare(
      'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(me.username)
      .first<{ preferences: string }>();
    if (row) {
      try {
        existing = JSON.parse(row.preferences) || {};
      } catch {}
    }
  } catch {}

  const cleanIncoming = sanitizePreferences(incoming);
  const merged = { ...DEFAULT_PREFERENCES, ...existing, ...cleanIncoming };
  const json = JSON.stringify(merged);

  try {
    const exists = await c.env.DB.prepare(
      'SELECT id FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(me.username)
      .first();

    if (exists) {
      await c.env.DB.prepare('UPDATE preferences SET preferences = ?, updated_at = ? WHERE username = ?')
        .bind(json, nowISO(), me.username)
        .run();
    } else {
      await c.env.DB.prepare('INSERT INTO preferences (username, preferences, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .bind(me.username, json, nowISO(), nowISO())
        .run();
    }
  } catch (e: any) {
    console.error('update-preferences:', e);
    return fail(c, 'تعذر حفظ التفضيلات', 500);
  }

  return success(c, {
    message: 'تم تحديث التفضيلات بنجاح',
    preferences: merged,
  });
});

/* ============================================================
   POST /api/update-time
   ============================================================ */
userRoutes.post('/update-time', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const seconds = parseInt(body.seconds, 10);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return fail(c, 'قيمة غير صالحة', 400);
  }

  let existing: any = {};
  try {
    const row = await c.env.DB.prepare(
      'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(me.username)
      .first<{ preferences: string }>();
    if (row) {
      try {
        existing = JSON.parse(row.preferences) || {};
      } catch {}
    }
  } catch {}

  const merged = { ...DEFAULT_PREFERENCES, ...existing, time: { seconds, unit: 'seconds' } };
  const json = JSON.stringify(merged);

  try {
    const exists = await c.env.DB.prepare(
      'SELECT id FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(me.username)
      .first();

    if (exists) {
      await c.env.DB.prepare('UPDATE preferences SET preferences = ?, updated_at = ? WHERE username = ?')
        .bind(json, nowISO(), me.username)
        .run();
    } else {
      await c.env.DB.prepare('INSERT INTO preferences (username, preferences, created_at, updated_at) VALUES (?, ?, ?, ?)')
        .bind(me.username, json, nowISO(), nowISO())
        .run();
    }
  } catch (e: any) {
    console.error('update-time:', e);
    return fail(c, 'تعذر حفظ الوقت', 500);
  }

  return success(c, { message: 'تم تحديث وقت الاستخدام', seconds });
});

/* ============================================================
   POST /api/track-activity
   ============================================================ */
userRoutes.post('/track-activity', requireAuth, async (c) => {
  const me = c.get('user')!;
  const now = nowISO();

  try {
    await c.env.DB.prepare(
      'UPDATE users SET last_activity = ?, last_activity_at = ? WHERE id = ?'
    )
      .bind(now, now, me.user_id)
      .run();
  } catch (e) {}

  return success(c, { server_time: now });
});

/* ============================================================
   GET /api/user-notifications
   ============================================================ */
userRoutes.get('/user-notifications', requireAuth, async (c) => {
  const me = c.get('user')!;
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query('limit') || '50', 10)));
  const popupOnly = c.req.query('popup') === '1';

  try {
    const whereClauses: string[] = ['recipient_user_id = ?'];
    const binds: any[] = [me.user_id];

    if (popupOnly) {
      whereClauses.push("delivery_type = 'popup'");
      whereClauses.push('is_dismissed = 0');
    } else {
      whereClauses.push('is_dismissed = 0');
    }

    const whereSql = 'WHERE ' + whereClauses.join(' AND ');

    const rows = await c.env.DB.prepare(
      `SELECT id, title, body, icon, action_label, action_url, action_color,
              delivery_type, is_read, read_at, is_dismissed, created_at
       FROM admin_notifications
       ${whereSql}
       ORDER BY id DESC LIMIT ${limit}`
    )
      .bind(...binds)
      .all();

    const unreadRow = await c.env.DB.prepare(
      "SELECT COUNT(*) as c FROM admin_notifications WHERE recipient_user_id = ? AND is_read = 0 AND is_dismissed = 0"
    )
      .bind(me.user_id)
      .first<{ c: number }>();

    return success(c, {
      notifications: rows.results || [],
      unread_count: unreadRow?.c || 0,
      count: (rows.results || []).length,
    });
  } catch (e: any) {
    console.error('user-notifications:', e);
    return fail(c, 'تعذر جلب الإشعارات', 500);
  }
});

/* ============================================================
   POST /api/user-notifications
   ============================================================ */
userRoutes.post('/user-notifications', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const action = String(body.action || '').trim();
  const id = parseInt(body.id, 10);

  if (action === 'mark_read' && Number.isFinite(id) && id > 0) {
    try {
      await c.env.DB.prepare(
        "UPDATE admin_notifications SET is_read = 1, read_at = ? WHERE id = ? AND recipient_user_id = ?"
      )
        .bind(nowISO(), id, me.user_id)
        .run();
      return success(c, { message: 'تم التعيين كمقروء' });
    } catch {
      return fail(c, 'تعذر التحديث', 500);
    }
  }

  if (action === 'mark_all_read') {
    try {
      await c.env.DB.prepare(
        "UPDATE admin_notifications SET is_read = 1, read_at = ? WHERE recipient_user_id = ? AND is_read = 0"
      )
        .bind(nowISO(), me.user_id)
        .run();
      return success(c, { message: 'تم تعليم الجميع كمقروء' });
    } catch {
      return fail(c, 'تعذر التحديث', 500);
    }
  }

  if (action === 'dismiss' && Number.isFinite(id) && id > 0) {
    try {
      await c.env.DB.prepare(
        "UPDATE admin_notifications SET is_dismissed = 1 WHERE id = ? AND recipient_user_id = ?"
      )
        .bind(id, me.user_id)
        .run();
      return success(c, { message: 'تم إخفاء الإشعار' });
    } catch {
      return fail(c, 'تعذر التحديث', 500);
    }
  }

  if (action === 'dismiss_all') {
    try {
      await c.env.DB.prepare(
        "UPDATE admin_notifications SET is_dismissed = 1 WHERE recipient_user_id = ? AND is_dismissed = 0"
      )
        .bind(me.user_id)
        .run();
      return success(c, { message: 'تم حذف جميع الإشعارات' });
    } catch {
      return fail(c, 'تعذر التحديث', 500);
    }
  }

  if (action === 'mark_popup_shown' && Number.isFinite(id) && id > 0) {
    try {
      await c.env.DB.prepare(
        "UPDATE admin_notifications SET is_delivered = 1, delivered_at = ? WHERE id = ? AND recipient_user_id = ?"
      )
        .bind(nowISO(), id, me.user_id)
        .run();
      return success(c, { message: 'تم التسجيل' });
    } catch {
      return fail(c, 'تعذر التسجيل', 500);
    }
  }

  return fail(c, 'action غير معروف', 400);
});

export default userRoutes;