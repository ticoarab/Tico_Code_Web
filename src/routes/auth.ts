/**
 * src/routes/auth.ts
 * Signup + Login + Logout + Check-Session + Check-Availability
 * STARTING_GOLD = 5
 *
 * Includes:
 *  - Ban check on login (blocks banned users)
 *  - Cancelled-but-paid subscription still grants access
 *  - Safe verifyResult handling (never undefined)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { ApiError, success, fail } from '../lib/errors';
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
import {
  getClientIP,
  getUserAgent,
  parseUserAgent,
  generateSessionId,
  nowISO,
} from '../lib/helpers';
import { SESSION_COOKIE, type AuthUser } from '../middleware/auth';

type AuthContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const auth = new Hono<AuthContext>();

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const LOGIN_MAX_FAILURES = 5;
const LOGIN_BLOCK_SECONDS = 60;
const SIGNUP_MAX_PER_24H = 3;

// 🎯 نقاط البداية: 5
const STARTING_GOLD = 5;

// ✅ أمني: كلمة مرور وهمية لتساوي زمن الاستجابة عند عدم وجود الحساب (منع تعداد الحسابات)
let dummyHashPromise: Promise<string> | null = null;
function getDummyHash(pepper: string): Promise<string> {
  if (!dummyHashPromise) dummyHashPromise = hashPassword('dummy-password-for-timing', pepper);
  return dummyHashPromise;
}
const INVALID_CREDENTIALS_MSG = 'البريد الإلكتروني أو كلمة المرور غير صحيحة';

async function createSession(
  c: any,
  userId: number,
  username: string,
  email: string
): Promise<string> {
  const sessionId = generateSessionId();
  const sessionKey = `session:${sessionId}`;

  await c.env.KV.put(
    sessionKey,
    JSON.stringify({
      user_id: userId,
      username,
      email,
      created_at: Date.now(),
    }),
    { expirationTtl: SESSION_TTL_SECONDS }
  );

  return sessionId;
}

async function destroySession(c: any, sessionId: string): Promise<void> {
  if (!sessionId) return;
  try {
    await c.env.KV.delete(`session:${sessionId}`);
  } catch (e) {
    console.error('destroySession error:', e);
  }
}

async function checkLoginBlock(env: Env, ip: string): Promise<{ blocked: boolean; remaining: number }> {
  try {
    const raw = await env.KV.get(`login:block:${ip}`, 'json');
    if (!raw) return { blocked: false, remaining: 0 };
    const data = raw as { expires_at: number };
    if (data.expires_at > Date.now()) {
      return {
        blocked: true,
        remaining: Math.ceil((data.expires_at - Date.now()) / 1000),
      };
    }
    return { blocked: false, remaining: 0 };
  } catch {
    return { blocked: false, remaining: 0 };
  }
}

async function recordFailedLogin(env: Env, ip: string): Promise<{ blocked: boolean; failures: number; remaining: number }> {
  try {
    const counterKey = `login:failures:${ip}`;
    const raw = await env.KV.get(counterKey);
    const current = raw ? parseInt(raw, 10) : 0;
    const next = current + 1;

    if (next >= LOGIN_MAX_FAILURES) {
      const expiresAt = Date.now() + LOGIN_BLOCK_SECONDS * 1000;
      await env.KV.put(
        `login:block:${ip}`,
        JSON.stringify({ expires_at: expiresAt }),
        { expirationTtl: LOGIN_BLOCK_SECONDS }
      );
      await env.KV.delete(counterKey);
      return { blocked: true, failures: next, remaining: LOGIN_BLOCK_SECONDS };
    }

    await env.KV.put(counterKey, String(next), { expirationTtl: 3600 });
    return { blocked: false, failures: next, remaining: 0 };
  } catch {
    return { blocked: false, failures: 0, remaining: 0 };
  }
}

async function clearLoginFailures(env: Env, ip: string): Promise<void> {
  try {
    await env.KV.delete(`login:failures:${ip}`);
    await env.KV.delete(`login:block:${ip}`);
  } catch {}
}

async function checkSignupRateLimit(env: Env, ip: string): Promise<{ allowed: boolean; current: number }> {
  try {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .replace('T', ' ')
      .replace(/\.\d+Z$/, '');
    const row = await env.DB.prepare(
      'SELECT COUNT(*) as c FROM signup_attempts WHERE ip_address = ? AND created_at > ?'
    )
      .bind(ip, dayAgo)
      .first<{ c: number }>();
    const current = row?.c || 0;
    return { allowed: current < SIGNUP_MAX_PER_24H, current };
  } catch {
    return { allowed: true, current: 0 };
  }
}

async function recordSignupAttempt(env: Env, ip: string, email: string): Promise<void> {
  try {
    await env.DB.prepare(
      'INSERT INTO signup_attempts (ip_address, email) VALUES (?, ?)'
    )
      .bind(ip, email)
      .run();
  } catch (e) {
    console.error('recordSignupAttempt error:', e);
  }
}

async function grantStartingGold(env: Env, userId: number): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO user_points (user_id, gems, gold, last_grant_at, updated_at)
       VALUES (?, 0, ?, ?, ?)`
    )
      .bind(userId, STARTING_GOLD, nowISO(), nowISO())
      .run();

    await env.DB.prepare(
      `INSERT INTO points_log (user_id, type, delta, reason, balance_after, created_at)
       VALUES (?, 'gold', ?, 'starting_grant', ?, ?)`
    )
      .bind(userId, STARTING_GOLD, STARTING_GOLD, nowISO())
      .run();
  } catch (e) {
    console.error('grantStartingGold error:', e);
  }
}

export { grantStartingGold, STARTING_GOLD, checkSignupRateLimit, recordSignupAttempt };

auth.post('/signup', async (c) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400, { code: 'invalid_json' });
  }

  const username = String(body.username || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const confirmPassword = String(body.confirm_password || '');
  const acceptTerms = !!body.accept_terms;
  const acceptPrivacy = !!body.accept_privacy;

  if (!username || !email || !password || !confirmPassword) {
    return fail(c, 'الرجاء ملء جميع الحقول', 400, { code: 'missing_fields' });
  }
  if (!isValidUsername(username)) {
    return fail(c, getUsernameValidationMessage(username), 400, { code: 'invalid_username' });
  }
  if (!isValidEmail(email)) {
    return fail(c, 'البريد الإلكتروني غير صحيح', 400, { code: 'invalid_email' });
  }
  const pwdCheck = isValidPassword(password);
  if (!pwdCheck.valid) {
    return fail(c, pwdCheck.message || 'كلمة المرور غير صالحة', 400, { code: 'invalid_password' });
  }
  if (password !== confirmPassword) {
    return fail(c, 'كلمتا المرور غير متطابقتين', 400, { code: 'password_mismatch' });
  }
  if (!acceptTerms) {
    return fail(c, 'يجب الموافقة على شروط الاستخدام', 400, { code: 'terms_required' });
  }
  if (!acceptPrivacy) {
    return fail(c, 'يجب الموافقة على سياسة الخصوصية', 400, { code: 'privacy_required' });
  }

  // التحقق من ملكية البريد برمز أُرسل إليه قبل إنشاء الحساب
  if (!(await c.env.KV.get(`signup_verified:${email.toLowerCase()}`))) {
    return fail(c, 'يجب التحقق من البريد الإلكتروني أولاً', 403, { code: 'email_not_verified' });
  }

  const ip = getClientIP(c);
  const ua = getUserAgent(c);

  const rateCheck = await checkSignupRateLimit(c.env, ip);
  if (!rateCheck.allowed) {
    return fail(
      c,
      `لقد تجاوزت الحد الأقصى لإنشاء الحسابات (${SIGNUP_MAX_PER_24H} حسابات في 24 ساعة)`,
      429,
      { code: 'signup_rate_limited', limit: SIGNUP_MAX_PER_24H }
    );
  }

  try {
    const existingUsername = await c.env.DB.prepare(
      'SELECT id FROM users WHERE username = ? LIMIT 1'
    )
      .bind(username)
      .first();
    if (existingUsername) {
      return fail(c, 'اسم المستخدم مستخدم بالفعل', 409, { code: 'username_taken' });
    }

    const existingEmail = await c.env.DB.prepare(
      'SELECT id FROM users WHERE email = ? LIMIT 1'
    )
      .bind(email)
      .first();
    if (existingEmail) {
      return fail(c, 'البريد الإلكتروني مستخدم بالفعل', 409, { code: 'email_taken' });
    }
  } catch (e: any) {
    console.error('signup availability check:', e);
    return fail(c, 'خطأ في التحقق من التوفر', 500, { code: 'server_error' });
  }

  const pepper = c.env.PASSWORD_PEPPER || '';
  let passwordHash: string;
  try {
    passwordHash = await hashPassword(password, pepper);
  } catch (e: any) {
    console.error('hashPassword error:', e);
    return fail(c, 'خطأ في تشفير كلمة المرور', 500, { code: 'server_error' });
  }

  let userId: number;
  try {
    const insertResult = await c.env.DB.prepare(
      `INSERT INTO users (username, email, password_hash, is_admin, created_at, updated_at)
       VALUES (?, ?, ?, 0, ?, ?)`
    )
      .bind(username, email, passwordHash, nowISO(), nowISO())
      .run();

    userId = insertResult.meta.last_row_id as number;
    if (!userId) throw new Error('Failed to get user_id');
  } catch (e: any) {
    console.error('insert user error:', e);
    return fail(c, 'تعذر إنشاء الحساب', 500, { code: 'server_error' });
  }

  await grantStartingGold(c.env, userId);

  try {
    await c.env.DB.prepare(
      `INSERT INTO subscriptions (user_id, plan, status, started_at)
       VALUES (?, 'free', 'active', ?)`
    )
      .bind(userId, nowISO())
      .run();
  } catch (e) {
    console.error('insert subscription error:', e);
  }

  const defaultPreferences = {
    theme: 'system',
    fontSize: 16,
    autoSave: true,
    saveInterval: 60,
    saveMode: 'unspecified',
    autoSaveNotify: true,
    redirectBehavior: 'landing',
    time: { seconds: 0, unit: 'seconds' },
  };
  try {
    await c.env.DB.prepare(
      `INSERT INTO preferences (username, preferences, created_at, updated_at)
       VALUES (?, ?, ?, ?)`
    )
      .bind(username, JSON.stringify(defaultPreferences), nowISO(), nowISO())
      .run();
  } catch (e) {
    console.error('insert preferences error:', e);
  }

  await recordSignupAttempt(c.env, ip, email);

  await c.env.KV.delete(`signup_verified:${email.toLowerCase()}`);
  const sessionId = await createSession(c, userId, username, email);

  const token = await signJWT(
    {
      user_id: userId,
      username,
      email,
      session_id: sessionId,
    },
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

  try {
    await c.env.DB.prepare(
      `UPDATE users SET last_login_at = ?, last_login_ip = ?, last_user_agent = ?, last_activity = ?, last_activity_at = ?, login_count = 1 WHERE id = ?`
    )
      .bind(nowISO(), ip, ua, nowISO(), nowISO(), userId)
      .run();
  } catch {}

  return success(c, {
    message: 'تم إنشاء الحساب بنجاح',
    user: {
      id: userId,
      username,
      email,
      name: username,
      plan: 'free',
      status: 'active',
    },
    preferences: defaultPreferences,
  });
});

auth.post('/login', async (c) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400, { code: 'invalid_json' });
  }

  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const rememberMe = !!body.remember_me;

  if (!email || !password) {
    return fail(c, 'الرجاء ملء جميع الحقول', 400, { code: 'missing_fields' });
  }
  if (!isValidEmail(email)) {
    return fail(c, 'البريد الإلكتروني غير صحيح', 400, { code: 'invalid_email' });
  }

  const ip = getClientIP(c);
  const ua = getUserAgent(c);

  const blockCheck = await checkLoginBlock(c.env, ip);
  if (blockCheck.blocked) {
    return fail(
      c,
      `أنت محظور مؤقتاً. حاول مجدداً بعد ${blockCheck.remaining} ثانية`,
      429,
      { code: 'login_blocked', retry_after: blockCheck.remaining }
    );
  }

  let userRow: any;
  try {
    userRow = await c.env.DB.prepare(
      'SELECT id, username, email, password_hash FROM users WHERE email = ? LIMIT 1'
    )
      .bind(email)
      .first();
  } catch (e: any) {
    console.error('login user fetch:', e);
    return fail(c, 'خطأ في الخادم', 500, { code: 'server_error' });
  }

  if (!userRow) {
    try { await verifyPassword(password, await getDummyHash(c.env.PASSWORD_PEPPER || ''), c.env.PASSWORD_PEPPER || ''); } catch {}
    const record = await recordFailedLogin(c.env, ip);
    if (record.blocked) {
      return fail(
        c,
        `تم حظرك مؤقتاً لمدة ${LOGIN_BLOCK_SECONDS} ثانية بسبب محاولات فاشلة متكررة`,
        429,
        { code: 'login_blocked', retry_after: LOGIN_BLOCK_SECONDS }
      );
    }
    const remaining = LOGIN_MAX_FAILURES - record.failures;
    return fail(c, INVALID_CREDENTIALS_MSG, 401, {
      code: 'invalid_credentials',
      remaining_attempts: remaining,
    });
  }

  const pepper = c.env.PASSWORD_PEPPER || '';
  let verifyResult: { ok: boolean; needsUpgrade?: boolean } = { ok: false };
  try {
    const r = await verifyPassword(password, userRow.password_hash, pepper);
    if (r && typeof r === 'object') {
      verifyResult = { ok: !!r.ok, needsUpgrade: !!r.needsUpgrade };
    }
  } catch (e: any) {
    console.error('verifyPassword error:', e);
    return fail(c, 'خطأ في التحقق', 500, { code: 'server_error' });
  }

  if (!verifyResult.ok) {
    const record = await recordFailedLogin(c.env, ip);
    if (record.blocked) {
      return fail(
        c,
        `تم حظرك مؤقتاً لمدة ${LOGIN_BLOCK_SECONDS} ثانية بسبب محاولات فاشلة متكررة`,
        429,
        { code: 'login_blocked', retry_after: LOGIN_BLOCK_SECONDS }
      );
    }
    const remaining = LOGIN_MAX_FAILURES - record.failures;
    return fail(c, INVALID_CREDENTIALS_MSG, 401, {
      code: 'invalid_credentials',
      remaining_attempts: remaining,
    });
  }

  // ✅ فحص الحظر — منع دخول المستخدمين المحظورين
  try {
    const ban = await c.env.DB.prepare(
      'SELECT id, reason, banned_until FROM admin_bans WHERE user_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1'
    )
      .bind(userRow.id)
      .first<any>();

    if (ban) {
      const nowSec = Math.floor(Date.now() / 1000);
      const remaining = ban.banned_until ? Math.max(0, ban.banned_until - nowSec) : null;

      if (ban.banned_until && remaining !== null && remaining <= 0) {
        await c.env.DB.prepare('UPDATE admin_bans SET is_active = 0, lifted_at = ? WHERE id = ?')
          .bind(nowISO(), ban.id)
          .run();
      } else {
        await recordFailedLogin(c.env, ip);
        return fail(c, 'حسابك محظور من قبل الإدارة', 403, {
          code: 'account_banned',
          reason: ban.reason,
          remaining,
          is_permanent: ban.banned_until === null,
        });
      }
    }
  } catch (e) {
    console.error('ban check on login:', e);
  }

  // ✅ ترقية تلقائية من bcrypt إلى PBKDF2
  if (verifyResult.needsUpgrade) {
    try {
      const newHash = await hashPassword(password, pepper);
      await c.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .bind(newHash, nowISO(), userRow.id)
        .run();
    } catch (e) {
      console.error('password auto-upgrade failed:', e);
    }
  }

  await clearLoginFailures(c.env, ip);

  let plan = 'free';
  try {
    const sub = await c.env.DB.prepare(
      'SELECT plan, status FROM subscriptions WHERE user_id = ? LIMIT 1'
    )
      .bind(userRow.id)
      .first<{ plan: string; status: string }>();
    if (sub && sub.status === 'active') {
      plan = sub.plan;
    }
  } catch {}

  const sessionId = await createSession(c, userRow.id, userRow.username, userRow.email);

  const token = await signJWT(
    {
      user_id: userRow.id,
      username: userRow.username,
      email: userRow.email,
      session_id: sessionId,
    },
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

  try {
    await c.env.DB.prepare(
      `UPDATE users SET last_login_at = ?, last_login_ip = ?, last_user_agent = ?, last_activity = ?, last_activity_at = ?, login_count = login_count + 1 WHERE id = ?`
    )
      .bind(nowISO(), ip, ua, nowISO(), nowISO(), userRow.id)
      .run();
  } catch {}

  let preferences: any = null;
  try {
    const prefRow = await c.env.DB.prepare(
      'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(userRow.username)
      .first<{ preferences: string }>();
    if (prefRow) {
      try {
        preferences = JSON.parse(prefRow.preferences);
      } catch {}
    }
  } catch {}

  return success(c, {
    message: 'تم تسجيل الدخول بنجاح',
    user: {
      id: userRow.id,
      username: userRow.username,
      email: userRow.email,
      name: userRow.username,
      plan,
      status: 'active',
    },
    preferences,
  });
});

auth.post('/logout', async (c) => {
  const user = c.get('user');
  if (user && user.session_id) {
    await destroySession(c, user.session_id);
  }
  clearCookie(c, SESSION_COOKIE, {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  });
  return success(c, { message: 'تم تسجيل الخروج بنجاح' });
});

auth.get('/check-session', async (c) => {
  const user = c.get('user');
  if (!user) {
    return fail(c, 'غير مسجل الدخول', 401, {
      loggedIn: false,
      plan: 'guest',
      status: 'guest',
    });
  }

  let subscription: any = null;
  let preferences: any = null;
  let plan = 'free';
  let subStatus = 'active';

  try {
    const sub = await c.env.DB.prepare(
      'SELECT plan, billing, status, started_at, last_payment_at, next_payment_at, cancelled_at FROM subscriptions WHERE user_id = ? LIMIT 1'
    )
      .bind(user.user_id)
      .first<any>();
    if (sub) {
      subscription = sub;

      if (sub.status === 'active') {
        plan = sub.plan;
        subStatus = 'active';
      } else if (sub.status === 'cancelled') {
        // ✅ إصلاح: الاشتراك الملغى يحتفظ بالوصول حتى next_payment_at
        const nextPayment = sub.next_payment_at ? new Date(sub.next_payment_at).getTime() : 0;
        const stillPaid = Number.isFinite(nextPayment) && nextPayment > Date.now();
        if (stillPaid) {
          plan = sub.plan;
          subStatus = 'cancelled';
        } else {
          plan = 'free';
          subStatus = 'expired';
        }
      } else if (sub.status === 'expired') {
        plan = 'free';
        subStatus = 'expired';
      }
    }
  } catch {}

  try {
    const prefRow = await c.env.DB.prepare(
      'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
    )
      .bind(user.username)
      .first<{ preferences: string }>();
    if (prefRow) {
      try {
        preferences = JSON.parse(prefRow.preferences);
      } catch {}
    }
  } catch {}

  return success(c, {
    loggedIn: true,
    user: {
      id: user.user_id,
      username: user.username,
      email: user.email,
      name: user.username,
      plan,
      planRaw: subscription?.plan || 'free',
      status: subStatus,
    },
    subscription,
    preferences,
    redirect_behavior: preferences?.redirectBehavior || 'landing',
  });
});

auth.get('/check-availability', async (c) => {
  const type = String(c.req.query('type') || '').trim();
  const value = String(c.req.query('value') || '').trim();

  if (!type || !value) {
    return c.json({ available: false, message: 'بيانات غير صالحة' }, 400);
  }

  if (type === 'username') {
    if (value.indexOf('@') !== -1 || value.indexOf('.') !== -1) {
      return c.json({
        available: false,
        field: 'username',
        valid: false,
        message: 'لا يمكن استخدام البريد الإلكتروني كاسم مستخدم',
      });
    }

    if (!isValidUsername(value)) {
      return c.json({
        available: false,
        field: 'username',
        valid: false,
        message: getUsernameValidationMessage(value),
      });
    }

    try {
      const inUsers = await c.env.DB.prepare(
        'SELECT id FROM users WHERE username = ? LIMIT 1'
      ).bind(value).first();

      const inProjects = await c.env.DB.prepare(
        'SELECT id FROM projects WHERE owner = ? LIMIT 1'
      ).bind(value).first();

      if (inUsers) {
        return c.json({
          available: false,
          field: 'username',
          valid: true,
          message: 'اسم المستخدم مستخدم بالفعل',
        });
      }
      if (inProjects) {
        return c.json({
          available: false,
          field: 'username',
          valid: true,
          message: 'اسم المستخدم مستخدم كمالك لمشاريع موجودة',
        });
      }
      return c.json({
        available: true,
        field: 'username',
        valid: true,
        message: 'اسم المستخدم متاح',
      });
    } catch (e) {
      console.error('check username:', e);
      return c.json({ available: false, message: 'خطأ في الخادم' }, 500);
    }
  }

  if (type === 'email') {
    if (!isValidEmail(value)) {
      return c.json({
        available: false,
        field: 'email',
        valid: false,
        message: 'البريد الإلكتروني غير صحيح',
      });
    }
    try {
      const exists = await c.env.DB.prepare(
        'SELECT id FROM users WHERE email = ? LIMIT 1'
      ).bind(value.toLowerCase()).first();
      return c.json({
        available: !exists,
        field: 'email',
        valid: true,
        message: exists ? 'البريد الإلكتروني مستخدم بالفعل' : 'البريد الإلكتروني متاح',
      });
    } catch (e) {
      console.error('check email:', e);
      return c.json({ available: false, message: 'خطأ في الخادم' }, 500);
    }
  }

  return c.json({ available: false, message: 'نوع غير معروف' }, 400);
});

export default auth;