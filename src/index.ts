import signupVerifyRoutes from './routes/signup-verify';
import passwordResetRoutes from './routes/password-reset';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import type { Env } from './types';
import { ApiError, fail } from './lib/errors';
import { authMiddleware, type AuthUser } from './middleware/auth';
import authRoutes from './routes/auth';
import publicRoutes from './routes/public';
import projectRoutes from './routes/projects';
import userRoutes from './routes/user';
import oauthRoutes from './routes/oauth';
import adminRoutes from './routes/admin';
import subscriptionRoutes from './routes/subscriptions';
import contactRoutes from './routes/contact';
import pointsRoutes, { PLAN_POINTS } from './routes/points';
import exportsRoutes from './routes/exports';
import accountRoutes from './routes/account';
import presenceRoutes from './routes/presence';
import admin2Routes from './routes/admin2';

export { RateLimiter } from './durable-objects/RateLimiter';
export { LoginTracker } from './durable-objects/LoginTracker';

const app = new Hono<{ Bindings: Env; Variables: { user: AuthUser | null } }>();

app.use('*', logger());

const PAGE_REWRITES: Record<string, string> = {
  '/help': '/help.html',
  '/faq': '/faq.html',
  '/contact': '/contact.html',
  '/privacy': '/privacy.html',
  '/terms': '/terms.html',
  '/login': '/login.html',
  '/signup': '/signup.html',
  '/pricing': '/pricing.html',
  '/checkout': '/checkout.html',
  '/admin': '/admin/index.html',
  '/admin-legacy': 'admin/admin-legacy.html',
  '/html-to-apk': '/html-to-apk.html',
  '/html-to-exe': '/html-to-exe.html',
  '/editor': '/editor/index.html',
};

const LEGACY_REDIRECTS: Record<string, string> = {
  '/account': '/dashboard/settings',
  '/settings': '/dashboard/settings',
  '/projects': '/dashboard/projects',
  '/dashboard.html': '/dashboard',
  '/subscription.html': '/dashboard/subscription',
  '/subscription': '/dashboard/subscription',
  // متصفحات وأدوات كلمات المرور تفتح هذا الرابط القياسي لتغيير كلمة المرور
  '/.well-known/change-password': '/dashboard/settings?action=change-password',
};

/**
 * يجلب ملفاً ثابتاً من ASSETS ويتتبّع أي تحويل (301/302/307/308) داخلياً.
 * السبب: ASSETS قد يردّ بتحويل من /dashboard/index.html إلى /dashboard/ فيعود المتصفح إلى الصفحة الرئيسية
 * بدل الصفحة الفرعية المطلوبة (/dashboard/subscription مثلاً).
 */
async function serveAsset(c: any, targetPath: string): Promise<Response> {
  let url = new URL(targetPath, c.req.url);
  for (let i = 0; i < 4; i++) {
    const req = new Request(url.toString(), { method: 'GET', headers: c.req.raw.headers });
    const res: Response = await c.env.ASSETS.fetch(req);
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('Location');
      if (!loc) return res;
      const next = new URL(loc, url);
      if (next.origin !== url.origin || next.pathname === url.pathname) return res;
      url = next;
      continue;
    }
    return res;
  }
  return new Response('Too many redirects', { status: 508 });
}

const DEV_ONLY_PAGES = ['/test.html', '/test', '/test-admin.html', '/test-subscriptions.html'];

app.use('*', async (c, next) => {
  const path = c.req.path;

  // ✅ أمني: صفحات الاختبار غير متاحة في الإنتاج
  if (DEV_ONLY_PAGES.includes(path) && c.env.APP_ENV !== 'development') {
    return c.text('الصفحة غير موجودة', 404);
  }

  if (LEGACY_REDIRECTS[path]) {
    return c.redirect(LEGACY_REDIRECTS[path], path.startsWith('/.well-known/') ? 302 : 301);
  }

  const hasExt = /\.[a-zA-Z0-9]+$/.test(path);

  // /dashboard و /dashboard/subscription و /dashboard/settings/xxx ... كلها تخدم نفس صفحة التطبيق (SPA)
  const isDashboard = path === '/dashboard' || path === '/dashboard/' || (path.startsWith('/dashboard/') && !hasExt);
  if (isDashboard) return serveAsset(c, '/dashboard/index.html');

  // لوحة المشرف: /admin و /admin/users ... (SPA) — بدون امتداد
  const isAdmin = path === '/admin' || path === '/admin/' || (path.startsWith('/admin/') && !hasExt);
  if (isAdmin) return serveAsset(c, '/admin/index.html');

  if (PAGE_REWRITES[path]) return serveAsset(c, PAGE_REWRITES[path]);

  await next();
});

function isAllowedOrigin(origin: string, env: Env, selfOrigin: string): boolean {
  if (!origin) return true;
  if (origin === selfOrigin) return true;
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  if (origin.endsWith('.ticoarab.workers.dev')) return true;
  if (origin === 'https://code.ticoarab.com') return true;
  if (origin === 'https://ticoarab.com') return true;
  // ✅ أمني: localhost مسموح خارج الإنتاج فقط
  if (env.APP_ENV !== 'production') {
    if (origin.startsWith('http://localhost:')) return true;
    if (origin.startsWith('http://127.0.0.1:')) return true;
  }
  return false;
}

app.use('/api/*', async (c, next) => {
  const selfOrigin = new URL(c.req.url).origin;
  const corsMiddleware = cors({
    origin: (origin) => (origin && isAllowedOrigin(origin, c.env, selfOrigin) ? origin : null),
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Stripe-Signature'],
    maxAge: 86400,
  });
  return corsMiddleware(c, next);
});

// ✅ أمني (دفاع إضافي ضد CSRF): رفض الطلبات المغيِّرة القادمة من Origin غير موثوق
app.use('/api/*', async (c, next) => {
  const m = c.req.method;
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return next();
  if (c.req.path === '/api/subscriptions/webhook') return next();
  const origin = c.req.header('Origin');
  if (origin && !isAllowedOrigin(origin, c.env, new URL(c.req.url).origin)) {
    return fail(c, 'مصدر الطلب غير مسموح', 403, { code: 'bad_origin' });
  }
  return next();
});

app.use('/api/*', async (c, next) => {
  if (c.req.path === '/api/subscriptions/webhook') {
    return next();
  }
  return authMiddleware(c, next);
});

app.route('/api', publicRoutes);
app.route('/api', authRoutes);
app.route('/api', passwordResetRoutes);
app.route('/api', signupVerifyRoutes);
app.route('/api', projectRoutes);
app.route('/api', userRoutes);
app.route('/api', contactRoutes);
app.route('/api/oauth', oauthRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/subscriptions', subscriptionRoutes);
app.route('/api/points', pointsRoutes);
app.route('/api/exports', exportsRoutes);
app.route('/api/account', accountRoutes);
app.route('/api/presence', presenceRoutes);
app.route('/api/admin2', admin2Routes);

app.notFound(async (c) => {
  if (c.req.path.startsWith('/api/')) {
    return fail(c, 'المسار غير موجود', 404, { code: 'not_found' });
  }
  try {
    return await c.env.ASSETS.fetch(c.req.raw);
  } catch {
    return c.text('الصفحة غير موجودة', 404);
  }
});

app.onError((err, c) => {
  if (err instanceof ApiError) {
    return fail(c, err.message, err.status, { code: err.code });
  }
  console.error('[Worker Error]', err);
  return fail(c, 'خطأ داخلي في الخادم', 500, { code: 'server_error' });
});

function withSecurityHeaders(res: Response, req: Request): Response {
  const headers = new Headers(res.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(self)');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  const pathname = new URL(req.url).pathname;
  if (pathname.startsWith('/api/')) {
    headers.set('Cache-Control', 'no-store');
  }
  // صفحات الإدارة واللوحة: لا تُفهرس ولا تُخزَّن
  if (pathname.startsWith('/admin') || pathname.startsWith('/dashboard')) {
    headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (!/\.(css|js|png|jpg|svg|ico|woff2?)$/i.test(pathname)) headers.set('Cache-Control', 'no-store');
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  fetch: async (request: Request, env: Env, ctx: ExecutionContext) => {
    const res = await app.fetch(request, env, ctx);
    // ردود التحويل (redirect) مع body فارغ تبقى كما هي
    return withSecurityHeaders(res, request);
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    console.log('[Cron] Running at', new Date().toISOString());

    ctx.waitUntil(
      (async () => {
        // 1. Auto-expire active subscriptions (3-day grace period)
        try {
          const r = await env.DB.prepare(
            "UPDATE subscriptions SET status = 'expired' WHERE status = 'active' AND next_payment_at IS NOT NULL AND datetime(next_payment_at, '+3 days') < datetime('now')"
          ).run();
          console.log('[Cron] Expired active subscriptions:', r.meta.changes);
        } catch (e) {
          console.error('[Cron] Expire active error:', e);
        }

        // 2. NEW: cancelled -> expired once the paid period ends
        try {
          const r2 = await env.DB.prepare(
            "UPDATE subscriptions SET status = 'expired' WHERE status = 'cancelled' AND next_payment_at IS NOT NULL AND datetime(next_payment_at) < datetime('now')"
          ).run();
          console.log('[Cron] Expired cancelled subscriptions:', r2.meta.changes);
        } catch (e) {
          console.error('[Cron] Expire cancelled error:', e);
        }

        // 3. Weekly gold grant (Sundays only)
        const now = new Date();
        if (now.getUTCDay() === 0) {
          try {
            // الخطة الفعلية لكل مستخدم (Pro/Business النشط أو الملغى ضمن الفترة المدفوعة)
            const users = await env.DB.prepare(
              `SELECT up.user_id AS user_id, up.gold AS gold, up.max_override AS max_override,
                 CASE
                   WHEN s.status = 'active' AND s.plan IN ('pro','business') THEN s.plan
                   WHEN s.status = 'cancelled' AND s.plan IN ('pro','business')
                        AND s.next_payment_at IS NOT NULL AND datetime(s.next_payment_at) > datetime('now') THEN s.plan
                   ELSE 'free'
                 END AS plan
               FROM user_points up
               LEFT JOIN subscriptions s ON s.user_id = up.user_id
               WHERE up.last_grant_at IS NULL OR datetime(up.last_grant_at, '+7 days') <= datetime('now')`
            ).all();

            let granted = 0;
            for (const u of users.results || []) {
              const currentGold = (u as any).gold || 0;
              const planKey = ((u as any).plan || 'free') as 'free' | 'pro' | 'business';
              const rules = PLAN_POINTS[planKey] || PLAN_POINTS.free;
              if (rules.weekly <= 0) continue; // Business: بدون نظام نقاط
              // رصيد أعلى من السقف (بعد خفض الخطة) يبقى كما هو ولا يُضاف إليه
              const capNow = (u as any).max_override != null ? (u as any).max_override : rules.max;
              const newGold = Math.min(capNow, currentGold + rules.weekly);
              if (newGold <= currentGold) continue;

              try {
                await env.DB.prepare(
                  "UPDATE user_points SET gold = ?, last_grant_at = datetime('now'), updated_at = datetime('now') WHERE user_id = ?"
                )
                  .bind(newGold, (u as any).user_id)
                  .run();

                await env.DB.prepare(
                  "INSERT INTO points_log (user_id, type, delta, reason, balance_after, created_at) VALUES (?, 'gold', ?, 'weekly_grant', ?, datetime('now'))"
                )
                  .bind((u as any).user_id, newGold - currentGold, newGold)
                  .run();

                granted++;
              } catch (e) {
                console.error('[Cron] Grant to user', (u as any).user_id, ':', e);
              }
            }
            console.log('[Cron] Weekly grant to', granted, 'users');
          } catch (e) {
            console.error('[Cron] Weekly grant error:', e);
          }
        }
      })()
    );
  },
};