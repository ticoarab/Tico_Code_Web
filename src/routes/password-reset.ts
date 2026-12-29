import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { hashPassword } from '../lib/password';
import { isValidEmail, isValidPassword } from '../lib/validators';
import { getClientIP, nowISO } from '../lib/helpers';
import { sendEmail, buildOtpEmail, buildPasswordChangedEmail } from '../lib/email';
import { createOtp, verifyOtp, discardOtp, clearFailures } from '../lib/account-security';
import { revokeAllUserSessions } from './account';

const router = new Hono<{ Bindings: Env }>();
const PURPOSE = 'forgot_password';
type User = { id: number; username: string; email: string };

async function limited(c: any, action: string, max: number): Promise<boolean> {
  const key = `pwreset:${action}:${getClientIP(c)}`;
  const count = parseInt((await c.env.KV.get(key)) || '0', 10);
  if (count >= max) return true;
  await c.env.KV.put(key, String(count + 1), { expirationTtl: 3600 });
  return false;
}

function findUser(env: Env, email: string) {
  return env.DB.prepare('SELECT id, username, email FROM users WHERE email = ? LIMIT 1').bind(email).first<User>();
}

router.post('/password/forgot', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) return fail(c, 'البريد الإلكتروني غير صحيح', 400);
  if (await limited(c, 'send', 10)) return fail(c, 'محاولات كثيرة، حاول لاحقاً', 429);

  // الإرسال في الخلفية والرد واحد دائماً حتى لا يُعرف إن كان البريد مسجلاً
  c.executionCtx.waitUntil((async () => {
    const user = await findUser(c.env, email);
    if (!user) return;
    const otp = await createOtp(c.env, user.id, PURPOSE, null);
    if (!otp.ok) return;
    const sent = await sendEmail(c.env, { to: user.email, ...buildOtpEmail('password_reset', otp.code, user.username) });
    if (!sent.ok) await discardOtp(c.env, user.id, PURPOSE);
  })());

  return success(c, { message: 'إن كان البريد مسجلاً فسيصلك رمز التحقق خلال دقائق' });
});

router.post('/password/reset', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const rule = isValidPassword(password);
  if (!rule.valid) return fail(c, rule.message || 'كلمة المرور ضعيفة', 400);
  if (await limited(c, 'verify', 20)) return fail(c, 'محاولات كثيرة، حاول لاحقاً', 429);

  const failKey = `pwreset:fail:${email}`;
  const failures = parseInt((await c.env.KV.get(failKey)) || '0', 10);
  if (failures >= 5) return fail(c, 'تم إيقاف المحاولات مؤقتاً لحماية حسابك، حاول لاحقاً', 429);

  const user = await findUser(c.env, email);
  const check = user ? await verifyOtp(c.env, user.id, PURPOSE, String(body.code || ''), null) : null;
  if (!user || !check || !check.ok) {
    await c.env.KV.put(failKey, String(failures + 1), { expirationTtl: 900 });
    return fail(c, 'الرمز غير صحيح أو منتهي الصلاحية', 400);
  }
  await c.env.KV.delete(failKey);

  const hash = await hashPassword(password, c.env.PASSWORD_PEPPER || '');
  await c.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .bind(hash, nowISO(), user.id).run();
  await clearFailures(c.env, user.id);
  await revokeAllUserSessions(c, user.id);
  c.executionCtx.waitUntil(sendEmail(c.env, { to: user.email, ...buildPasswordChangedEmail(user.username) }));

  return success(c, { message: 'تم تغيير كلمة المرور، سجّل دخولك الآن' });
});

export default router;
