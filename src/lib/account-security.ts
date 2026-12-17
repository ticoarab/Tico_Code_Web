/**
 * src/lib/account-security.ts
 * أدوات أمان الحساب (كلها فوق KV):
 *  1) الحظر التصاعدي عند كلمة المرور الخاطئة (يستخدمه كل ما يطلب كلمة المرور الحالية)
 *  2) رموز OTP من 6 أرقام (مهاشة، 10 دقائق، 5 محاولات)
 *  3) جلسات تحقق مؤقتة (reauth) تسمح بالانتقال للخطوة التالية بعد التحقق
 *
 * مستويات الحظر (تراكمية لكل مستخدم، وتُصفَّر عند النجاح أو بعد 24 ساعة بلا محاولات):
 *   5 أخطاء  → حظر 60 ثانية
 *   10 أخطاء → حظر 5 دقائق
 *   15 خطأ   → حظر 15 دقيقة
 *   20 خطأ   → المستوى الأخير: إنهاء الجلسة فوراً + حظر ساعة
 */
import type { Env } from '../types';

/* ============================================================
   1) الحظر التصاعدي
   ============================================================ */
export const LOCK_LEVELS: { at: number; lockSec: number; final?: boolean }[] = [
  { at: 5, lockSec: 60 },
  { at: 10, lockSec: 300 },
  { at: 15, lockSec: 900 },
  { at: 20, lockSec: 3600, final: true },
];

const FAIL_TTL_SECONDS = 24 * 60 * 60;

interface FailState {
  count: number;
  until: number; // ms
}

export interface LockStatus {
  locked: boolean;
  retry_after: number; // ثوانٍ
  blocked_until: number; // ms (0 إن لم يكن محظوراً)
  attempts_left: number;
  level: number; // 0..4
}

async function readFail(env: Env, userId: number): Promise<FailState> {
  try {
    const raw = (await env.KV.get(`acct:fail:${userId}`, 'json')) as FailState | null;
    if (raw && typeof raw.count === 'number') return { count: raw.count, until: raw.until || 0 };
  } catch {}
  return { count: 0, until: 0 };
}

function levelOf(count: number): number {
  let lvl = 0;
  for (let i = 0; i < LOCK_LEVELS.length; i++) if (count >= LOCK_LEVELS[i].at) lvl = i + 1;
  return lvl;
}

function attemptsLeftFor(count: number): number {
  for (const l of LOCK_LEVELS) if (count < l.at) return l.at - count;
  return 0;
}

export async function getLockStatus(env: Env, userId: number): Promise<LockStatus> {
  const st = await readFail(env, userId);
  const now = Date.now();
  const locked = st.until > now;
  return {
    locked,
    retry_after: locked ? Math.ceil((st.until - now) / 1000) : 0,
    blocked_until: locked ? st.until : 0,
    attempts_left: attemptsLeftFor(st.count),
    level: levelOf(st.count),
  };
}

export interface FailureResult extends LockStatus {
  final: boolean; // المستوى الأخير: يجب إنهاء الجلسة
}

export async function recordFailure(env: Env, userId: number): Promise<FailureResult> {
  const st = await readFail(env, userId);
  const count = st.count + 1;
  const last = LOCK_LEVELS[LOCK_LEVELS.length - 1];

  let lockSec = 0;
  let final = false;
  if (count >= last.at) {
    // المستوى الأخير: كل خطأ إضافي يجدد الحظر ويُنهي الجلسة
    lockSec = last.lockSec;
    final = true;
  } else {
    const hit = LOCK_LEVELS.find((l) => l.at === count);
    if (hit) lockSec = hit.lockSec;
  }

  const until = lockSec > 0 ? Date.now() + lockSec * 1000 : st.until;
  try {
    await env.KV.put(`acct:fail:${userId}`, JSON.stringify({ count, until }), {
      expirationTtl: FAIL_TTL_SECONDS,
    });
  } catch (e) {
    console.error('recordFailure KV:', e);
  }

  const locked = until > Date.now();
  return {
    locked,
    retry_after: locked ? Math.ceil((until - Date.now()) / 1000) : 0,
    blocked_until: locked ? until : 0,
    attempts_left: attemptsLeftFor(count),
    level: levelOf(count),
    final,
  };
}

export async function clearFailures(env: Env, userId: number): Promise<void> {
  try {
    await env.KV.delete(`acct:fail:${userId}`);
  } catch {}
}

/* ============================================================
   2) رموز OTP
   ============================================================ */
export const OTP_TTL_SECONDS = 10 * 60;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN = 60;
export const OTP_MAX_SENDS_PER_HOUR = 5;

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return toHex(sig);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function generateOtpCode(): string {
  // رفض القيم الزائدة لتوزيع منتظم بدون انحياز
  const limit = Math.floor(0xffffffff / 1000000) * 1000000;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return String(buf[0] % 1000000).padStart(6, '0');
}

interface OtpRecord {
  hash: string;
  exp: number; // ms
  attempts: number;
  email: string | null;
}

function otpSecret(env: Env): string {
  return (env.JWT_SECRET || '') + '|' + (env.PASSWORD_PEPPER || '') + '|otp';
}

export type OtpCreateResult =
  | { ok: true; code: string }
  | { ok: false; code: 'cooldown' | 'too_many_sends'; retry_after: number };

/** ينشئ رمزاً جديداً (يستبدل أي رمز سابق لنفس الغرض) بعد فحص مهلة الانتظار والحد الساعي */
export async function createOtp(
  env: Env,
  userId: number,
  purpose: string,
  email: string | null
): Promise<OtpCreateResult> {
  try {
    const cdKey = `acct:otpcd:${userId}:${purpose}`;
    const cd = await env.KV.get(cdKey);
    if (cd) {
      const until = parseInt(cd, 10) || 0;
      return { ok: false, code: 'cooldown', retry_after: Math.max(1, Math.ceil((until - Date.now()) / 1000)) };
    }

    const cntKey = `acct:otpcnt:${userId}`;
    const cnt = parseInt((await env.KV.get(cntKey)) || '0', 10) || 0;
    if (cnt >= OTP_MAX_SENDS_PER_HOUR) {
      return { ok: false, code: 'too_many_sends', retry_after: 3600 };
    }

    const code = generateOtpCode();
    const hash = await hmacHex(otpSecret(env), `${userId}:${purpose}:${code}`);
    const rec: OtpRecord = { hash, exp: Date.now() + OTP_TTL_SECONDS * 1000, attempts: 0, email };

    await env.KV.put(`acct:otp:${userId}:${purpose}`, JSON.stringify(rec), { expirationTtl: OTP_TTL_SECONDS + 60 });
    await env.KV.put(cdKey, String(Date.now() + OTP_RESEND_COOLDOWN * 1000), { expirationTtl: OTP_RESEND_COOLDOWN });
    await env.KV.put(cntKey, String(cnt + 1), { expirationTtl: 3600 });

    return { ok: true, code };
  } catch (e) {
    console.error('createOtp:', e);
    return { ok: false, code: 'cooldown', retry_after: 30 };
  }
}

/** يلغي الرمز الأخير (مثلاً إذا فشل إرسال البريد) حتى لا يبقى المستخدم في انتظار */
export async function discardOtp(env: Env, userId: number, purpose: string): Promise<void> {
  try {
    await env.KV.delete(`acct:otp:${userId}:${purpose}`);
    await env.KV.delete(`acct:otpcd:${userId}:${purpose}`);
  } catch {}
}

export type OtpVerifyResult =
  | { ok: true }
  | { ok: false; code: 'otp_missing' | 'otp_expired' | 'otp_invalid' | 'otp_locked'; attempts_left: number };

export async function verifyOtp(
  env: Env,
  userId: number,
  purpose: string,
  code: string,
  email: string | null
): Promise<OtpVerifyResult> {
  const key = `acct:otp:${userId}:${purpose}`;
  let rec: OtpRecord | null = null;
  try {
    rec = (await env.KV.get(key, 'json')) as OtpRecord | null;
  } catch {}
  if (!rec) return { ok: false, code: 'otp_missing', attempts_left: 0 };

  if (rec.exp <= Date.now()) {
    await env.KV.delete(key).catch(() => {});
    return { ok: false, code: 'otp_expired', attempts_left: 0 };
  }
  if (rec.attempts >= OTP_MAX_ATTEMPTS) {
    await env.KV.delete(key).catch(() => {});
    return { ok: false, code: 'otp_locked', attempts_left: 0 };
  }

  const clean = String(code || '').replace(/\D/g, '');
  const expected = await hmacHex(otpSecret(env), `${userId}:${purpose}:${clean}`);
  const emailOk = rec.email === null || rec.email === (email || '');

  if (clean.length === 6 && emailOk && safeEqual(expected, rec.hash)) {
    await env.KV.delete(key).catch(() => {}); // استخدام واحد فقط
    return { ok: true };
  }

  rec.attempts += 1;
  const left = Math.max(0, OTP_MAX_ATTEMPTS - rec.attempts);
  if (left === 0) {
    await env.KV.delete(key).catch(() => {});
    return { ok: false, code: 'otp_locked', attempts_left: 0 };
  }
  const ttl = Math.max(60, Math.ceil((rec.exp - Date.now()) / 1000));
  await env.KV.put(key, JSON.stringify(rec), { expirationTtl: ttl }).catch(() => {});
  return { ok: false, code: 'otp_invalid', attempts_left: left };
}

/* ============================================================
   3) جلسات التحقق المؤقتة (reauth)
   ============================================================ */
export const REAUTH_TTL_SECONDS = 15 * 60;

export interface ReauthRecord {
  user_id: number;
  session_id: string;
  purpose: 'password' | 'email';
  via: 'password' | 'otp';
  exp: number;
  new_email?: string;
  email_verified?: boolean;
}

export async function createReauth(
  env: Env,
  userId: number,
  sessionId: string,
  purpose: 'password' | 'email',
  via: 'password' | 'otp'
): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const rec: ReauthRecord = {
    user_id: userId,
    session_id: sessionId,
    purpose,
    via,
    exp: Date.now() + REAUTH_TTL_SECONDS * 1000,
  };
  await env.KV.put(`acct:reauth:${token}`, JSON.stringify(rec), { expirationTtl: REAUTH_TTL_SECONDS });
  return token;
}

export async function getReauth(
  env: Env,
  token: string,
  userId: number,
  sessionId: string,
  purpose: 'password' | 'email'
): Promise<ReauthRecord | null> {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  try {
    const rec = (await env.KV.get(`acct:reauth:${token}`, 'json')) as ReauthRecord | null;
    if (!rec) return null;
    if (rec.user_id !== userId || rec.session_id !== sessionId || rec.purpose !== purpose) return null;
    if (rec.exp <= Date.now()) return null;
    return rec;
  } catch {
    return null;
  }
}

export async function saveReauth(env: Env, token: string, rec: ReauthRecord): Promise<void> {
  const ttl = Math.max(60, Math.ceil((rec.exp - Date.now()) / 1000));
  await env.KV.put(`acct:reauth:${token}`, JSON.stringify(rec), { expirationTtl: ttl });
}

export async function consumeReauth(env: Env, token: string): Promise<void> {
  try {
    await env.KV.delete(`acct:reauth:${token}`);
  } catch {}
}