/**
 * src/routes/contact.ts
 * نموذج التواصل — public endpoint
 * POST /api/contact
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { getClientIP, getUserAgent, nowISO } from '../lib/helpers';
import { isValidEmail } from '../lib/validators';
import type { AuthUser } from '../middleware/auth';

type ContactContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const contact = new Hono<ContactContext>();

/* ============================================================
   Rate limit config
   ============================================================ */
const RATE_LIMIT_MAX = 3;         // 3 رسائل
const RATE_LIMIT_WINDOW = 3600;   // لكل ساعة لكل IP

const MAX_NAME = 100;
const MAX_EMAIL = 190;
const MAX_PHONE = 25;
const MAX_SUBJECT = 200;
const MAX_MESSAGE = 5000;
const MIN_MESSAGE = 10;

/* ============================================================
   POST /api/contact
   Body: { full_name, email, phone?, subject, message, website? (honeypot) }
   ============================================================ */
contact.post('/contact', async (c) => {
    const ip = getClientIP(c);
    const ua = getUserAgent(c);

    /* ---------- Rate limit (KV based) ---------- */
    try {
        const rlKey = `contact:rl:${ip}`;
        const existing = await c.env.KV.get(rlKey);
        const count = existing ? parseInt(existing, 10) : 0;
        if (count >= RATE_LIMIT_MAX) {
            return fail(
                c,
                'لقد تجاوزت الحد المسموح من الرسائل (3 في الساعة). حاول لاحقاً.',
                429,
                { code: 'rate_limited', retry_after: RATE_LIMIT_WINDOW }
            );
        }
        await c.env.KV.put(rlKey, String(count + 1), { expirationTtl: RATE_LIMIT_WINDOW });
    } catch (e) {
        // KV unavailable — fail open (don't block legitimate users)
        console.warn('contact rate limit KV error:', e);
    }

    /* ---------- Parse body ---------- */
    let body: any;
    try {
        body = await c.req.json();
    } catch {
        return fail(c, 'بيانات غير صالحة', 400, { code: 'invalid_json' });
    }

    /* ---------- Honeypot check (silent reject) ---------- */
    if (body.website && String(body.website).trim() !== '') {
        // Bot detected — return success to not reveal the honeypot
        return success(c, { message: 'تم استلام رسالتك بنجاح!' });
    }

    /* ---------- Extract + validate ---------- */
    const fullName = String(body.full_name || '').trim().substring(0, MAX_NAME);
    const email = String(body.email || '').trim().toLowerCase().substring(0, MAX_EMAIL);
    const phone = String(body.phone || '').trim().substring(0, MAX_PHONE);
    const subject = String(body.subject || '').trim().substring(0, MAX_SUBJECT);
    const message = String(body.message || '').trim();

    if (!fullName || fullName.length < 2) {
        return fail(c, 'الاسم الكامل مطلوب (حرفان على الأقل)', 400, { code: 'invalid_name' });
    }
    if (!email || !isValidEmail(email)) {
        return fail(c, 'البريد الإلكتروني غير صحيح', 400, { code: 'invalid_email' });
    }
    if (!subject || subject.length < 3) {
        return fail(c, 'الموضوع مطلوب (3 أحرف على الأقل)', 400, { code: 'invalid_subject' });
    }
    if (!message || message.length < MIN_MESSAGE) {
        return fail(
            c,
            `الرسالة يجب أن تكون ${MIN_MESSAGE} أحرف على الأقل`,
            400,
            { code: 'message_too_short' }
        );
    }
    if (message.length > MAX_MESSAGE) {
        return fail(
            c,
            `الرسالة طويلة جداً (حد ${MAX_MESSAGE} حرف)`,
            400,
            { code: 'message_too_long' }
        );
    }

    /* ---------- Insert ---------- */
    try {
        await c.env.DB.prepare(
            `INSERT INTO contact_messages
             (source, full_name, email, phone, subject, message, ip_address, user_agent, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`
        )
            .bind(
                'platform',
                fullName,
                email,
                phone || null,
                subject,
                message,
                ip,
                ua.substring(0, 500),
                nowISO()
            )
            .run();
    } catch (e: any) {
        console.error('contact insert:', e);
        return fail(c, 'تعذر حفظ رسالتك. حاول لاحقاً.', 500, { code: 'db_error' });
    }

    /* ---------- Log activity (best effort) ---------- */
    try {
        await c.env.DB.prepare(
            `INSERT INTO user_activity_log
             (user_id, action, details, ip_address, user_agent, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`
        )
            .bind(
                0,
                'contact_submitted',
                JSON.stringify({ email, subject: subject.substring(0, 80) }),
                ip,
                ua.substring(0, 500),
                nowISO()
            )
            .run();
    } catch {
        // ignore — audit log is best-effort
    }

    return success(c, {
        message: 'تم استلام رسالتك بنجاح! سنتواصل معك خلال 24-48 ساعة.',
    });
});

/* ============================================================
   GET /api/contact/health  (اختياري للاختبار)
   ============================================================ */
contact.get('/contact/health', async (c) => {
    return success(c, {
        status: 'ok',
        rate_limit: RATE_LIMIT_MAX,
        window_seconds: RATE_LIMIT_WINDOW,
    });
});

export default contact;