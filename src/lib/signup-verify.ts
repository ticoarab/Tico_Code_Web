import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { isValidEmail } from '../lib/validators';
import { getClientIP } from '../lib/helpers';
import { sendEmail, buildOtpEmail } from '../lib/email';
import { generateOtpCode } from '../lib/account-security';

const router = new Hono<{ Bindings: Env }>();
const CODE_TTL = 600;
const VERIFIED_TTL = 1800;
const MAX_ATTEMPTS = 5;
const LOCK_TTL = 900;
const LOCKED_MSG = 'تم إيقاف المحاولات مؤقتاً لحماية حسابك، حاول لاحقاً';

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function hitLimit(env: Env, key: string, max: number, ttl: number): Promise<boolean> {
  const count = parseInt((await env.KV.get(key)) || '0', 10);
  if (count >= max) return true;
  await env.KV.put(key, String(count + 1), { expirationTtl: ttl });
  return false;
}

router.post('/signup/send-code', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const username = String(body.username || '').trim() || 'مستخدم';
  if (!isValidEmail(email)) return fail(c, 'البريد الإلكتروني غير صحيح', 400, { code: 'invalid_email' });

  if (await c.env.KV.get(`signup_lock:${email}`)) return fail(c, LOCKED_MSG, 429, { code: 'otp_locked' });

  const taken = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').bind(email).first();
  if (taken) return fail(c, 'البريد الإلكتروني مستخدم بالفعل', 409, { code: 'email_taken' });

  if (await hitLimit(c.env, `signup_send_ip:${getClientIP(c)}`, 10, 3600) ||
      await hitLimit(c.env, `signup_send:${email}`, 5, 3600)) {
    return fail(c, 'محاولات كثيرة، حاول لاحقاً', 429, { code: 'rate_limited' });
  }
  if (await c.env.KV.get(`signup_cooldown:${email}`)) {
    return fail(c, 'انتظر دقيقة قبل طلب رمز جديد', 400, { code: 'cooldown' });
  }

  const code = generateOtpCode();
  const sent = await sendEmail(c.env, { to: email, ...buildOtpEmail('signup', code, username) });
  if (!sent.ok) return fail(c, 'تعذر إرسال البريد، حاول لاحقاً', 502, { code: 'email_failed' });

  await c.env.KV.put(`signup_otp:${email}`, JSON.stringify({ hash: await sha256(`${email}:${code}`), attempts: 0 }), { expirationTtl: CODE_TTL });
  await c.env.KV.put(`signup_cooldown:${email}`, '1', { expirationTtl: 60 });
  return success(c, { message: 'تم إرسال رمز التحقق إلى بريدك' });
});

router.post('/signup/verify-code', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const code = String(body.code || '').trim();

  if (await c.env.KV.get(`signup_lock:${email}`)) return fail(c, LOCKED_MSG, 429, { code: 'otp_locked' });

  const raw = await c.env.KV.get(`signup_otp:${email}`);
  if (!raw) return fail(c, 'انتهت صلاحية الرمز، اطلب رمزاً جديداً', 400, { code: 'otp_expired' });
  const rec = JSON.parse(raw) as { hash: string; attempts: number };

  if (rec.attempts >= MAX_ATTEMPTS) {
    await c.env.KV.delete(`signup_otp:${email}`);
    return fail(c, 'تجاوزت عدد المحاولات، اطلب رمزاً جديداً', 429, { code: 'otp_locked' });
  }
  if ((await sha256(`${email}:${code}`)) !== rec.hash) {
    rec.attempts += 1;
    if (rec.attempts >= MAX_ATTEMPTS) {
      await c.env.KV.delete(`signup_otp:${email}`);
      await c.env.KV.put(`signup_lock:${email}`, '1', { expirationTtl: LOCK_TTL });
      return fail(c, LOCKED_MSG, 429, { code: 'otp_locked' });
    }
    await c.env.KV.put(`signup_otp:${email}`, JSON.stringify(rec), { expirationTtl: CODE_TTL });
    return fail(c, 'الرمز غير صحيح', 400, { code: 'otp_invalid' });
  }

  await c.env.KV.delete(`signup_otp:${email}`);
  await c.env.KV.put(`signup_verified:${email}`, '1', { expirationTtl: VERIFIED_TTL });
  return success(c, { message: 'تم التحقق من البريد' });
});

export default router;
