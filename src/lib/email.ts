/**
 * src/lib/email.ts
 * إرسال البريد عبر Resend (HTTP API) + قوالب الرسائل الأمنية.
 *
 * لماذا Resend وليس Nodemailer؟
 *  - المشروع يعمل على Cloudflare Workers، ولا يمكنه فتح اتصال SMTP مباشر (Nodemailer يحتاج TCP).
 *  - Resend موجود أصلاً في Env (RESEND_API_KEY) ويعمل بطلب HTTPS عادي.
 *
 * سياسة العناوين (حسب سجل بريد تيكو عرب):
 *  - المرسل دائماً noreply@ticoarab.com
 *  - support@ticoarab.com في تذييل كل رسالة وكـ Reply-To
 *  - admin@ticoarab.com ممنوع تماماً (لا يُرسل منه ولا إليه ولا يظهر في أي رسالة)
 */
import type { Env } from '../types';

export const EMAIL_NOREPLY = 'noreply@ticoarab.com';
export const EMAIL_SUPPORT = 'support@ticoarab.com';
const FORBIDDEN_ADDRESSES = ['admin@ticoarab.com'];

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface SendEmailResult {
  ok: boolean;
  id?: string;
  error?: string;
}

/** يخفي جزءاً من البريد: reda@gmail.com → re***@gmail.com */
export function maskEmail(email: string): string {
  const at = String(email || '').indexOf('@');
  if (at < 1) return '***';
  const local = email.substring(0, at);
  const domain = email.substring(at + 1);
  const visible = local.length <= 2 ? local.substring(0, 1) : local.substring(0, 2);
  return visible + '***@' + domain;
}

function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveFrom(env: Env): string {
  const configured = String(env.RESEND_FROM_EMAIL || '').trim().toLowerCase();
  const address =
    configured &&
    configured.endsWith('@ticoarab.com') &&
    !FORBIDDEN_ADDRESSES.includes(configured)
      ? configured
      : EMAIL_NOREPLY;
  const name = String(env.RESEND_FROM_NAME || 'Tico Code').replace(/[<>"\r\n]/g, '').trim() || 'Tico Code';
  return `${name} <${address}>`;
}

export async function sendEmail(env: Env, input: SendEmailInput): Promise<SendEmailResult> {
  const key = env.RESEND_API_KEY;
  if (!key) {
    console.error('[email] RESEND_API_KEY غير مضبوط');
    return { ok: false, error: 'not_configured' };
  }

  const to = String(input.to || '').trim().toLowerCase();
  if (!to || FORBIDDEN_ADDRESSES.includes(to)) {
    return { ok: false, error: 'invalid_recipient' };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resolveFrom(env),
        to: [to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        reply_to: EMAIL_SUPPORT,
      }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      console.error('[email] Resend error:', res.status, data && data.message);
      return { ok: false, error: (data && data.message) || `HTTP ${res.status}` };
    }
    return { ok: true, id: data && data.id };
  } catch (e: any) {
    console.error('[email] network error:', e);
    return { ok: false, error: String(e) };
  }
}

/* ============================================================
   القوالب
   ============================================================ */
function layout(title: string, bodyHtml: string): string {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#eef4fb;font-family:Tahoma,Arial,sans-serif;direction:rtl;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef4fb;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d4e2ee;">
        <tr><td style="background:#0b3b5c;padding:20px 24px;text-align:right;">
          <span style="color:#ffffff;font-size:20px;font-weight:bold;">تيكو كود</span>
        </td></tr>
        <tr><td style="padding:28px 24px;color:#0a1a2b;font-size:15px;line-height:1.9;text-align:right;">
          <h2 style="margin:0 0 14px;font-size:19px;color:#0b3b5c;">${esc(title)}</h2>
          ${bodyHtml}
        </td></tr>
        <tr><td style="padding:16px 24px;background:#f5f9fe;border-top:1px solid #d4e2ee;color:#4a6076;font-size:12.5px;line-height:1.8;text-align:right;">
          تحتاج مساعدة؟ راسلنا على <a href="mailto:${EMAIL_SUPPORT}" style="color:#0082a0;">${EMAIL_SUPPORT}</a><br>
          هذه رسالة آلية من تيكو كود، لا ترد عليها مباشرة.
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function formatWhen(date: Date = new Date()): string {
  const iso = date.toISOString();
  return iso.substring(0, 10) + ' ' + iso.substring(11, 16) + ' UTC';
}

function warnBox(text: string): string {
  return `<p style="margin:18px 0 0;padding:12px 14px;background:#fff6e0;border:1px solid #f3d27a;border-radius:10px;color:#6b4e00;font-size:13.5px;">${text}</p>`;
}

export type OtpPurpose = 'password_reset' | 'email_new' | 'signup';

export function buildOtpEmail(purpose: OtpPurpose, code: string, username: string): { subject: string; html: string; text: string } {
  const what = purpose === 'password_reset' ? 'استعادة كلمة المرور' : purpose === 'signup' ? 'تأكيد بريدك الإلكتروني' : 'تأكيد بريدك الإلكتروني الجديد';
  const subject = `رمز التحقق: ${code}`;
  const intro =
    purpose === 'password_reset'
      ? `مرحباً ${esc(username)}، طلبتَ تغيير كلمة مرور حسابك. استخدم الرمز التالي للمتابعة:`
      : purpose === 'signup'
      ? `مرحباً ${esc(username)}، استخدم الرمز التالي لتأكيد بريدك وإكمال إنشاء حسابك:`
      : `مرحباً ${esc(username)}، طلبتَ تغيير البريد الإلكتروني لحسابك إلى هذا العنوان. استخدم الرمز التالي لتأكيد أنه بريدك:`;
  const html = layout(what, `
    <p style="margin:0 0 16px;">${intro}</p>
    <p style="margin:0 0 16px;text-align:center;">
      <span style="display:inline-block;padding:14px 26px;background:#eef4fb;border:2px dashed #00a8cc;border-radius:12px;font-size:32px;letter-spacing:10px;font-weight:bold;color:#0b3b5c;direction:ltr;">${esc(code)}</span>
    </p>
    ${warnBox('لا تشارك هذا الرمز مع أي شخص، حتى لو قال إنه من فريق تيكو كود. إذا لم تطلب هذا الرمز فتجاهل الرسالة.')}
  `);
  const text = `${what}\n\nرمز التحقق: ${code}\nلا تشارك هذا الرمز مع أحد. إذا لم تطلبه فتجاهل الرسالة.\n\nللمساعدة: ${EMAIL_SUPPORT}`;
  return { subject, html, text };
}

export function buildPasswordChangedEmail(username: string, when?: Date): { subject: string; html: string; text: string } {
  const t = formatWhen(when);
  const subject = 'تم تغيير كلمة مرور حسابك';
  const html = layout('تم تغيير كلمة المرور', `
    <p style="margin:0 0 12px;">مرحباً ${esc(username)}،</p>
    <p style="margin:0 0 12px;">نخبرك أنه تم تغيير كلمة مرور حسابك في تيكو كود بنجاح.</p>
    <p style="margin:0;">وقت العملية: <b dir="ltr">${t}</b></p>
    ${warnBox('إذا لم تكن أنت من قام بذلك، تواصل معنا فوراً على ' + EMAIL_SUPPORT + ' حتى نحمي حسابك.')}
  `);
  const text = `تم تغيير كلمة مرور حسابك في تيكو كود.\nوقت العملية: ${t}\nإذا لم تكن أنت، تواصل معنا فوراً: ${EMAIL_SUPPORT}`;
  return { subject, html, text };
}

export function buildUsernameChangedEmail(oldName: string, newName: string, when?: Date): { subject: string; html: string; text: string } {
  const t = formatWhen(when);
  const subject = 'تم تغيير اسم المستخدم';
  const html = layout('تم تغيير اسم المستخدم', `
    <p style="margin:0 0 12px;">تم تغيير اسم المستخدم لحسابك في تيكو كود.</p>
    <p style="margin:0 0 6px;">الاسم السابق: <b>${esc(oldName)}</b></p>
    <p style="margin:0 0 12px;">الاسم الجديد: <b>${esc(newName)}</b></p>
    <p style="margin:0;">وقت العملية: <b dir="ltr">${t}</b></p>
    ${warnBox('إذا لم تكن أنت من قام بذلك، تواصل معنا فوراً على ' + EMAIL_SUPPORT + '.')}
  `);
  const text = `تم تغيير اسم المستخدم من ${oldName} إلى ${newName}.\nوقت العملية: ${t}\nإذا لم تكن أنت، تواصل معنا فوراً: ${EMAIL_SUPPORT}`;
  return { subject, html, text };
}

/** تأكيد إلى البريد الجديد */
export function buildEmailChangedNewEmail(username: string, when?: Date): { subject: string; html: string; text: string } {
  const t = formatWhen(when);
  const subject = 'تم ربط هذا البريد بحسابك';
  const html = layout('تم تحديث بريد حسابك', `
    <p style="margin:0 0 12px;">مرحباً ${esc(username)}،</p>
    <p style="margin:0 0 12px;">تم تحديث البريد الإلكتروني لحسابك في تيكو كود، وهذا هو بريدك الجديد الآن. ستصلك عليه كل إشعارات الحساب.</p>
    <p style="margin:0;">وقت العملية: <b dir="ltr">${t}</b></p>
  `);
  const text = `تم تحديث بريد حسابك في تيكو كود، وهذا هو بريدك الجديد.\nوقت العملية: ${t}\nللمساعدة: ${EMAIL_SUPPORT}`;
  return { subject, html, text };
}

/** تنبيه أمني إلى البريد القديم (مع إخفاء جزء من البريد الجديد) */
export function buildEmailChangedOldEmail(username: string, newEmail: string, when?: Date): { subject: string; html: string; text: string } {
  const t = formatWhen(when);
  const masked = maskEmail(newEmail);
  const subject = 'تنبيه أمني: تم تغيير بريد حسابك';
  const html = layout('تم تغيير بريد حسابك', `
    <p style="margin:0 0 12px;">مرحباً ${esc(username)}،</p>
    <p style="margin:0 0 12px;">تم تغيير البريد الإلكتروني لحسابك في تيكو كود إلى: <b dir="ltr">${esc(masked)}</b></p>
    <p style="margin:0;">وقت العملية: <b dir="ltr">${t}</b></p>
    ${warnBox('إذا لم تكن أنت من قام بذلك، تواصل معنا فوراً على ' + EMAIL_SUPPORT + ' حتى نساعدك في استعادة حسابك.')}
  `);
  const text = `تم تغيير بريد حسابك في تيكو كود إلى ${masked}.\nوقت العملية: ${t}\nإذا لم تكن أنت، تواصل معنا فوراً: ${EMAIL_SUPPORT}`;
  return { subject, html, text };
}

export function buildSessionTerminatedEmail(username: string, when?: Date): { subject: string; html: string; text: string } {
  const t = formatWhen(when);
  const subject = 'تنبيه أمني: محاولات فاشلة على حسابك';
  const html = layout('محاولات فاشلة متكررة', `
    <p style="margin:0 0 12px;">مرحباً ${esc(username)}،</p>
    <p style="margin:0 0 12px;">رصدنا عدة محاولات خاطئة لإدخال كلمة المرور داخل حسابك، فأنهينا الجلسة الحالية لحمايته.</p>
    <p style="margin:0;">وقت الحدث: <b dir="ltr">${t}</b></p>
    ${warnBox('إذا لم تكن أنت، غيّر كلمة مرورك فوراً وتواصل معنا على ' + EMAIL_SUPPORT + '.')}
  `);
  const text = `أنهينا جلسة حسابك بعد محاولات خاطئة متكررة لإدخال كلمة المرور.\nوقت الحدث: ${t}\nإذا لم تكن أنت، غيّر كلمة مرورك وتواصل معنا: ${EMAIL_SUPPORT}`;
  return { subject, html, text };
}