/**
 * src/routes/account.ts
 * مسارات أمان الحساب متعددة الخطوات  (تُركَّب تحت /api/account)
 *
 *  GET  /lock-status            حالة الحظر الحالية (لعداد النافذة)
 *  POST /verify-password        خطوة 1: كلمة المرور الحالية → reauth_token
 *  POST /forgot/send            "نسيت كلمة المرور": إرسال OTP إلى بريد الحساب
 *  POST /forgot/verify          التحقق من OTP → reauth_token (لتغيير كلمة المرور)
 *  POST /password/commit        خطوة 2: تعيين كلمة المرور الجديدة
 *  POST /email/start            التحقق من البريد الجديد وإرسال OTP إليه
 *  POST /email/verify-code      التحقق من رمز البريد الجديد
 *  POST /email/commit           حفظ البريد الجديد + إشعارات البريد القديم والجديد
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAuth, SESSION_COOKIE, type AuthUser } from '../middleware/auth';
import { hashPassword, verifyPassword } from '../lib/password';
import { signJWT } from '../lib/jwt';
import { setCookie, clearCookie } from '../lib/cookies';
import { isValidEmail, isValidPassword } from '../lib/validators';
import { getClientIP, getUserAgent, nowISO, generateSessionId } from '../lib/helpers';
import {
  maskEmail,
  sendEmail,
  buildOtpEmail,
  buildPasswordChangedEmail,
  buildEmailChangedNewEmail,
  buildEmailChangedOldEmail,
  buildSessionTerminatedEmail,
} from '../lib/email';
import {
  getLockStatus,
  recordFailure,
  clearFailures,
  createOtp,
  discardOtp,
  verifyOtp,
  createReauth,
  getReauth,
  saveReauth,
  consumeReauth,
  OTP_TTL_SECONDS,
  OTP_RESEND_COOLDOWN,
  OTP_MAX_ATTEMPTS,
} from '../lib/account-security';

type AccountContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const account = new Hono<AccountContext>();

const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/* ============================================================
   Helpers
   ============================================================ */
function bg(c: any, p: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(p);
  } catch {
    p.catch(() => {});
  }
}

async function logActivity(c: any, userId: number, action: string, details: unknown): Promise<void> {
  try {
    await c.env.DB.prepare(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
      .bind(userId, action, JSON.stringify(details), getClientIP(c), getUserAgent(c), nowISO())
      .run();
  } catch {}
}

async function loadUser(c: any, userId: number): Promise<{ id: number; username: string; email: string; password_hash: string } | null> {
  try {
    return await c.env.DB.prepare('SELECT id, username, email, password_hash FROM users WHERE id = ? LIMIT 1')
      .bind(userId)
      .first();
  } catch (e) {
    console.error('account loadUser:', e);
    return null;
  }
}

async function createSession(c: any, userId: number, username: string, email: string): Promise<string> {
  const sessionId = generateSessionId();
  await c.env.KV.put(
    `session:${sessionId}`,
    JSON.stringify({ user_id: userId, username, email, created_at: Date.now() }),
    { expirationTtl: SESSION_TTL_SECONDS }
  );
  return sessionId;
}

async function issueSessionCookie(c: any, userId: number, username: string, email: string): Promise<void> {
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

export async function revokeAllUserSessions(c: any, userId: number): Promise<number> {
  let deleted = 0;
  try {
    let cursor: string | undefined = undefined;
    for (let i = 0; i < 10; i++) {
      const list: any = await c.env.KV.list({ prefix: 'session:', cursor });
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
      cursor = list.cursor;
      if (!cursor) break;
    }
  } catch (e) {
    console.error('revokeAllUserSessions:', e);
  }
  return deleted;
}

/** المستوى الأخير من الحظر: إنهاء الجلسة وإخراج المستخدم */
async function terminateSession(c: any, me: AuthUser, email: string): Promise<Response> {
  try {
    if (me.session_id) await c.env.KV.delete(`session:${me.session_id}`);
  } catch {}
  clearCookie(c, SESSION_COOKIE, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax' });
  await logActivity(c, me.user_id, 'session_terminated_failed_attempts', {});
  const mail = buildSessionTerminatedEmail(me.username);
  bg(c, sendEmail(c.env, { to: email, ...mail }));
  return fail(c, 'أنهينا جلستك لأسباب أمنية بعد محاولات خاطئة كثيرة. سجّل الدخول من جديد.', 401, {
    code: 'session_terminated',
  });
}

function lockedResponse(c: any, s: { retry_after: number; blocked_until: number; level: number }): Response {
  return fail(c, 'تم إيقاف المحاولات مؤقتاً بسبب كلمة مرور خاطئة', 429, {
    code: 'account_locked',
    retry_after: s.retry_after,
    blocked_until: s.blocked_until,
    level: s.level,
  });
}

/* ============================================================
   GET /lock-status
   ============================================================ */
account.get('/lock-status', requireAuth, async (c) => {
  const me = c.get('user')!;
  const s = await getLockStatus(c.env, me.user_id);
  return success(c, { ...s });
});

/* ============================================================
   POST /verify-password   { password, purpose: 'password' | 'email' }
   ============================================================ */
account.post('/verify-password', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const purpose = body.purpose === 'email' ? 'email' : body.purpose === 'password' ? 'password' : null;
  const password = String(body.password || '');
  if (!purpose) return fail(c, 'purpose غير صالح', 400);
  if (!password) return fail(c, 'أدخل كلمة المرور الحالية', 400, { code: 'password_required' });
  if (password.length > 100) return fail(c, 'كلمة المرور غير صحيحة', 401, { code: 'wrong_password' });

  const lock = await getLockStatus(c.env, me.user_id);
  if (lock.locked) return lockedResponse(c, lock);

  const user = await loadUser(c, me.user_id);
  if (!user) return fail(c, 'المستخدم غير موجود', 404);

  const check = await verifyPassword(password, user.password_hash, c.env.PASSWORD_PEPPER || '');
  if (!check.ok) {
    const r = await recordFailure(c.env, me.user_id);
    if (r.final) return terminateSession(c, me, user.email);
    if (r.locked) return lockedResponse(c, r);
    return fail(c, 'كلمة المرور الحالية غير صحيحة', 401, {
      code: 'wrong_password',
      attempts_left: r.attempts_left,
      level: r.level,
    });
  }

  await clearFailures(c.env, me.user_id);
  const token = await createReauth(c.env, me.user_id, me.session_id, purpose, 'password');
  return success(c, { reauth_token: token });
});

/* ============================================================
   POST /forgot/send   (نسيت كلمة المرور → رمز إلى بريد الحساب)
   ============================================================ */
account.post('/forgot/send', requireAuth, async (c) => {
  const me = c.get('user')!;
  const user = await loadUser(c, me.user_id);
  if (!user) return fail(c, 'المستخدم غير موجود', 404);

  const otp = await createOtp(c.env, me.user_id, 'password_reset', null);
  if (!otp.ok) {
    return fail(
      c,
      otp.code === 'cooldown'
        ? 'انتظر قليلاً قبل طلب رمز جديد'
        : 'وصلت إلى الحد الأقصى لإرسال الرموز هذه الساعة. حاول لاحقاً.',
      429,
      { code: otp.code === 'cooldown' ? 'otp_cooldown' : 'otp_too_many', retry_after: otp.retry_after }
    );
  }

  const mail = buildOtpEmail('password_reset', otp.code, user.username);
  const sent = await sendEmail(c.env, { to: user.email, ...mail });
  if (!sent.ok) {
    await discardOtp(c.env, me.user_id, 'password_reset');
    return fail(c, 'تعذر إرسال الرمز إلى بريدك الآن. حاول بعد قليل.', 502, { code: 'email_failed' });
  }

  await logActivity(c, me.user_id, 'password_reset_otp_sent', {});
  return success(c, {
    masked_email: maskEmail(user.email),
    expires_in: OTP_TTL_SECONDS,
    cooldown: OTP_RESEND_COOLDOWN,
    max_attempts: OTP_MAX_ATTEMPTS,
  });
});

/* ============================================================
   POST /forgot/verify   { code }
   ============================================================ */
account.post('/forgot/verify', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const r = await verifyOtp(c.env, me.user_id, 'password_reset', String(body.code || ''), null);
  if (!r.ok) {
    const msg =
      r.code === 'otp_expired'
        ? 'انتهت صلاحية الرمز. اطلب رمزاً جديداً.'
        : r.code === 'otp_locked'
        ? 'استخدمت كل المحاولات. اطلب رمزاً جديداً.'
        : r.code === 'otp_missing'
        ? 'لا يوجد رمز نشط. اطلب رمزاً جديداً.'
        : 'الرمز غير صحيح';
    return fail(c, msg, 400, { code: r.code, attempts_left: r.attempts_left });
  }

  const token = await createReauth(c.env, me.user_id, me.session_id, 'password', 'otp');
  return success(c, { reauth_token: token });
});

/* ============================================================
   POST /password/commit   { reauth_token, new_password, confirm_password }
   ============================================================ */
account.post('/password/commit', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const token = String(body.reauth_token || '');
  const rec = await getReauth(c.env, token, me.user_id, me.session_id, 'password');
  if (!rec) return fail(c, 'انتهت جلسة التحقق. ابدأ من جديد.', 403, { code: 'reauth_required' });

  const newPassword = String(body.new_password || '');
  const confirm = String(body.confirm_password || '');
  if (!newPassword) return fail(c, 'أدخل كلمة المرور الجديدة', 400);
  if (newPassword !== confirm) return fail(c, 'كلمتا المرور غير متطابقتين', 400);
  const rules = isValidPassword(newPassword);
  if (!rules.valid) return fail(c, rules.message || 'كلمة المرور غير صالحة', 400);
  if (newPassword.length > 100) return fail(c, 'كلمة المرور طويلة (الحد 100 حرف)', 400);

  const user = await loadUser(c, me.user_id);
  if (!user) return fail(c, 'المستخدم غير موجود', 404);
  const pepper = c.env.PASSWORD_PEPPER || '';

  const same = await verifyPassword(newPassword, user.password_hash, pepper);
  if (same.ok) return fail(c, 'كلمة المرور الجديدة مطابقة لكلمة المرور الحالية', 400, { code: 'same_password' });

  let newHash: string;
  try {
    newHash = await hashPassword(newPassword, pepper);
    await c.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .bind(newHash, nowISO(), user.id)
      .run();
  } catch (e) {
    console.error('password commit:', e);
    return fail(c, 'تعذر تحديث كلمة المرور', 500);
  }

  await consumeReauth(c.env, token);
  await clearFailures(c.env, me.user_id);
  const revoked = await revokeAllUserSessions(c, user.id);
  await issueSessionCookie(c, user.id, user.username, user.email);
  await logActivity(c, user.id, 'password_changed', { via: rec.via, sessions_revoked: revoked });

  const mail = buildPasswordChangedEmail(user.username);
  bg(c, sendEmail(c.env, { to: user.email, ...mail }));

  return success(c, { message: 'تم تغيير كلمة المرور بنجاح', sessions_revoked: revoked });
});

/* ============================================================
   POST /email/start   { reauth_token, new_email }  → يرسل OTP إلى البريد الجديد
   ============================================================ */
account.post('/email/start', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const token = String(body.reauth_token || '');
  const rec = await getReauth(c.env, token, me.user_id, me.session_id, 'email');
  if (!rec || rec.via !== 'password') {
    return fail(c, 'انتهت جلسة التحقق. ابدأ من جديد.', 403, { code: 'reauth_required' });
  }

  const newEmail = String(body.new_email || '').trim().toLowerCase();
  if (!newEmail) return fail(c, 'أدخل البريد الجديد', 400);
  if (!isValidEmail(newEmail)) return fail(c, 'صيغة البريد غير صحيحة', 400, { code: 'invalid_email' });

  const user = await loadUser(c, me.user_id);
  if (!user) return fail(c, 'المستخدم غير موجود', 404);
  if (newEmail === String(user.email).toLowerCase()) {
    return fail(c, 'البريد الجديد مطابق لبريدك الحالي', 400, { code: 'same_email' });
  }

  try {
    const exists = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1')
      .bind(newEmail, user.id)
      .first();
    if (exists) return fail(c, 'هذا البريد مستخدم في حساب آخر', 409, { code: 'email_taken' });
  } catch (e) {
    console.error('email uniqueness:', e);
    return fail(c, 'خطأ في التحقق', 500);
  }

  const otp = await createOtp(c.env, me.user_id, 'email_new', newEmail);
  if (!otp.ok) {
    return fail(
      c,
      otp.code === 'cooldown'
        ? 'انتظر قليلاً قبل طلب رمز جديد'
        : 'وصلت إلى الحد الأقصى لإرسال الرموز هذه الساعة. حاول لاحقاً.',
      429,
      { code: otp.code === 'cooldown' ? 'otp_cooldown' : 'otp_too_many', retry_after: otp.retry_after }
    );
  }

  const mail = buildOtpEmail('email_new', otp.code, user.username);
  const sent = await sendEmail(c.env, { to: newEmail, ...mail });
  if (!sent.ok) {
    await discardOtp(c.env, me.user_id, 'email_new');
    return fail(c, 'تعذر إرسال الرمز إلى هذا البريد. تأكد من صحته وحاول مرة أخرى.', 502, { code: 'email_failed' });
  }

  rec.new_email = newEmail;
  rec.email_verified = false;
  await saveReauth(c.env, token, rec);

  return success(c, {
    masked_email: maskEmail(newEmail),
    expires_in: OTP_TTL_SECONDS,
    cooldown: OTP_RESEND_COOLDOWN,
    max_attempts: OTP_MAX_ATTEMPTS,
  });
});

/* ============================================================
   POST /email/verify-code   { reauth_token, code }
   ============================================================ */
account.post('/email/verify-code', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const token = String(body.reauth_token || '');
  const rec = await getReauth(c.env, token, me.user_id, me.session_id, 'email');
  if (!rec || rec.via !== 'password' || !rec.new_email) {
    return fail(c, 'انتهت جلسة التحقق. ابدأ من جديد.', 403, { code: 'reauth_required' });
  }

  const r = await verifyOtp(c.env, me.user_id, 'email_new', String(body.code || ''), rec.new_email);
  if (!r.ok) {
    const msg =
      r.code === 'otp_expired'
        ? 'انتهت صلاحية الرمز. اطلب رمزاً جديداً.'
        : r.code === 'otp_locked'
        ? 'استخدمت كل المحاولات. اطلب رمزاً جديداً.'
        : r.code === 'otp_missing'
        ? 'لا يوجد رمز نشط. اطلب رمزاً جديداً.'
        : 'الرمز غير صحيح';
    return fail(c, msg, 400, { code: r.code, attempts_left: r.attempts_left });
  }

  rec.email_verified = true;
  await saveReauth(c.env, token, rec);
  return success(c, { verified: true, masked_email: maskEmail(rec.new_email) });
});

/* ============================================================
   POST /email/commit   { reauth_token }
   ============================================================ */
account.post('/email/commit', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const token = String(body.reauth_token || '');
  const rec = await getReauth(c.env, token, me.user_id, me.session_id, 'email');
  if (!rec || rec.via !== 'password' || !rec.new_email || !rec.email_verified) {
    return fail(c, 'أكّد البريد الجديد بالرمز أولاً', 403, { code: 'reauth_required' });
  }

  const user = await loadUser(c, me.user_id);
  if (!user) return fail(c, 'المستخدم غير موجود', 404);

  const oldEmail = user.email;
  const newEmail = rec.new_email;

  try {
    const exists = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1')
      .bind(newEmail, user.id)
      .first();
    if (exists) return fail(c, 'هذا البريد مستخدم في حساب آخر', 409, { code: 'email_taken' });

    await c.env.DB.prepare('UPDATE users SET email = ?, updated_at = ? WHERE id = ?')
      .bind(newEmail, nowISO(), user.id)
      .run();
  } catch (e: any) {
    console.error('email commit:', e);
    const dup = String(e && e.message).toLowerCase().includes('unique');
    return fail(c, dup ? 'هذا البريد مستخدم في حساب آخر' : 'تعذر تحديث البريد', dup ? 409 : 500);
  }

  await consumeReauth(c.env, token);
  try {
    if (me.session_id) await c.env.KV.delete(`session:${me.session_id}`);
  } catch {}
  await issueSessionCookie(c, user.id, user.username, newEmail);
  await logActivity(c, user.id, 'email_changed', { from: maskEmail(oldEmail), to: maskEmail(newEmail) });

  // إشعاران: تأكيد للبريد الجديد، وتنبيه أمني للقديم (مع إخفاء جزء من الجديد)
  bg(c, sendEmail(c.env, { to: newEmail, ...buildEmailChangedNewEmail(user.username) }));
  bg(c, sendEmail(c.env, { to: oldEmail, ...buildEmailChangedOldEmail(user.username, newEmail) }));

  return success(c, {
    message: 'تم تحديث البريد الإلكتروني بنجاح',
    user: { username: user.username, email: newEmail },
  });
});

export default account;