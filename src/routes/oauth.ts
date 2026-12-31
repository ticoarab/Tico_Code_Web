/**
 * src/routes/oauth.ts
 * OAuth 2.0 — Google, Facebook, GitHub
 */
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import type { Env } from '../types';
import { hashPassword } from '../lib/password';
import { signJWT } from '../lib/jwt';
import { setCookie, clearCookie } from '../lib/cookies';
import { SESSION_COOKIE, type AuthUser } from '../middleware/auth';
import { getClientIP, getUserAgent, generateSessionId, nowISO } from '../lib/helpers';
import { isValidEmail, isValidUsername, isValidPassword } from '../lib/validators';
import { success, fail } from '../lib/errors';
import { grantStartingGold, checkSignupRateLimit, recordSignupAttempt } from './auth';

type OAuthContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const oauth = new Hono<OAuthContext>();

const SUPPORTED_PROVIDERS = ['google', 'facebook', 'github'];
const STATE_TTL_SECONDS = 600;
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const PENDING_COOKIE = 'oauth_pending';
const PENDING_TTL_SECONDS = 900;

/* ============================================================
   Helpers
   ============================================================ */

interface OAuthConfig {
  clientId: string;
  clientSecret: string;
  authUrl: string;
  tokenUrl: string;
  userInfoUrl: string;
  scope: string;
  extraAuthParams?: Record<string, string>;
}

interface OAuthProfile {
  oauthId: string;
  email: string;
  name?: string;
  username?: string;
}

function generateState(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getBaseUrl(env: Env): string {
  return (env.APP_BASE_URL || 'https://tico-code-web.ticoarab.workers.dev').replace(/\/$/, '');
}

function getRedirectUri(env: Env, provider: string): string {
  return `${getBaseUrl(env)}/api/oauth/${provider}/callback`;
}

function getProviderLabel(provider: string): string {
  if (provider === 'google') return 'Google';
  if (provider === 'facebook') return 'Facebook';
  if (provider === 'github') return 'GitHub';
  return provider;
}

function getProviderLabelAr(provider: string): string {
  if (provider === 'google') return 'جوجل';
  if (provider === 'facebook') return 'فيسبوك';
  if (provider === 'github') return 'GitHub';
  return provider;
}

function getProviderConfig(env: Env, provider: string): OAuthConfig | null {
  if (provider === 'google') {
    if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return null;
    return {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
      authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      userInfoUrl: 'https://www.googleapis.com/oauth2/v3/userinfo',
      scope: 'openid email profile',
      extraAuthParams: {
        access_type: 'online',
        prompt: 'select_account',
      },
    };
  }
  if (provider === 'facebook') {
    if (!env.FACEBOOK_CLIENT_ID || !env.FACEBOOK_CLIENT_SECRET) return null;
    return {
      clientId: env.FACEBOOK_CLIENT_ID,
      clientSecret: env.FACEBOOK_CLIENT_SECRET,
      authUrl: 'https://www.facebook.com/v18.0/dialog/oauth',
      tokenUrl: 'https://graph.facebook.com/v18.0/oauth/access_token',
      userInfoUrl: 'https://graph.facebook.com/me?fields=id,name,email',
      scope: 'email,public_profile',
    };
  }
  if (provider === 'github') {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) return null;
    return {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
      authUrl: 'https://github.com/login/oauth/authorize',
      tokenUrl: 'https://github.com/login/oauth/access_token',
      userInfoUrl: 'https://api.github.com/user',
      scope: 'read:user user:email',
      extraAuthParams: {
        allow_signup: 'true',
      },
    };
  }
  return null;
}

function getReturnPath(redirect?: string): string {
  if (redirect === 'signup') return '/signup';
  if (redirect === 'login') return '/login';
  return '/login';
}

function redirectWithError(returnPath: string, code: string, provider: string): Response {
  const params = new URLSearchParams({
    oauth_error: code,
    oauth_provider: getProviderLabel(provider),
  });
  return new Response(null, {
    status: 302,
    headers: { Location: `${returnPath}?${params.toString()}` },
  });
}

function redirectWithCancel(returnPath: string, provider: string): Response {
  const params = new URLSearchParams({
    oauth_cancelled: '1',
    oauth_provider: getProviderLabel(provider),
  });
  return new Response(null, {
    status: 302,
    headers: { Location: `${returnPath}?${params.toString()}` },
  });
}

function redirectToSuccess(): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: '/dashboard?oauth_success=1' },
  });
}

async function generateUniqueUsername(db: D1Database, suggested: string): Promise<string> {
  let clean = (suggested || '').trim();
  const atPos = clean.indexOf('@');
  if (atPos !== -1) clean = clean.substring(0, atPos);

  clean = clean
    .toLowerCase()
    .replace(/[^a-z0-9_\u0600-\u06FF]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  if (clean === '') clean = 'user';
  if ([...clean].length < 3) clean = clean + 'user';
  if ([...clean].length > 26) clean = [...clean].slice(0, 26).join('');
  if (/^[0-9]+$/.test(clean)) clean = 'user' + clean;

  for (let i = 0; i < 100; i++) {
    const candidate = i === 0 ? clean : `${clean}_${i}`;
    try {
      const inUsers = await db
        .prepare('SELECT id FROM users WHERE username = ? LIMIT 1')
        .bind(candidate)
        .first();
      const inProjects = await db
        .prepare('SELECT id FROM projects WHERE owner = ? LIMIT 1')
        .bind(candidate)
        .first();
      if (!inUsers && !inProjects) return candidate;
    } catch {}
  }

  return 'user_' + Math.random().toString(36).substring(2, 10);
}

async function findOrCreateOAuthUser(
  env: Env,
  provider: string,
  profile: OAuthProfile
): Promise<
  | { success: true; userId: number; username: string; email: string; isNew: false }
  | { success: true; isNew: true; suggested: string }
  | { success: false; error: string }
> {
  const db = env.DB;

  // 1. Check by OAuth identity
  try {
    const byOAuth = await db
      .prepare(
        'SELECT id, username, email FROM users WHERE oauth_provider = ? AND oauth_id = ? LIMIT 1'
      )
      .bind(provider, profile.oauthId)
      .first<any>();

    if (byOAuth) {
      return {
        success: true,
        userId: byOAuth.id,
        username: byOAuth.username,
        email: byOAuth.email,
        isNew: false,
      };
    }
  } catch (e: any) {
    console.error('oauth find by provider:', e);
    return { success: false, error: 'provider_error' };
  }

  // 2. Check by email
  try {
    const byEmail = await db
      .prepare('SELECT id, username, email, oauth_provider FROM users WHERE email = ? LIMIT 1')
      .bind(profile.email)
      .first<any>();

    if (byEmail) {
      // البريد نفسه (موثّق من المزوّد) يعني أنه نفس الحساب؛ لا نستبدل ربطاً سابقاً بمزوّد آخر
      if (!byEmail.oauth_provider) {
        try {
          await db
            .prepare('UPDATE users SET oauth_provider = ?, oauth_id = ?, updated_at = ? WHERE id = ?')
            .bind(provider, profile.oauthId, nowISO(), byEmail.id)
            .run();
        } catch (e: any) {
          console.error('oauth link:', e);
        }
      }

      return {
        success: true,
        userId: byEmail.id,
        username: byEmail.username,
        email: byEmail.email,
        isNew: false,
      };
    }
  } catch (e: any) {
    console.error('oauth find by email:', e);
    return { success: false, error: 'provider_error' };
  }

  // 3. حساب جديد: لا يُنشأ هنا، بل بعد نافذة "إعداد الحساب"
  try {
    const suggested = await generateUniqueUsername(db, profile.username || profile.name || profile.email);
    return { success: true, isNew: true, suggested };
  } catch (e: any) {
    console.error('generate unique username:', e);
    return { success: false, error: 'user_creation_failed' };
  }
}

interface PendingOAuth {
  provider: string;
  oauthId: string;
  email: string;
}

async function createOAuthUser(env: Env, pending: PendingOAuth, username: string, password: string): Promise<number | null> {
  const db = env.DB;
  const passwordHash = await hashPassword(password, env.PASSWORD_PEPPER || '');

  let userId: number;
  try {
    const result = await db
      .prepare(
        `INSERT INTO users
         (username, email, password_hash, is_admin, oauth_provider, oauth_id, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?)`
      )
      .bind(username, pending.email, passwordHash, pending.provider, pending.oauthId, nowISO(), nowISO())
      .run();

    userId = result.meta.last_row_id as number;
    if (!userId) throw new Error('No last_row_id');
  } catch (e: any) {
    console.error('oauth create user:', e);
    return null;
  }

  // ✅ Grant starting gold (15) + log — replaces old "gold=0"
  await grantStartingGold(env, userId);

  // Create free subscription
  try {
    await db
      .prepare(
        `INSERT INTO subscriptions (user_id, plan, status, started_at)
         VALUES (?, 'free', 'active', ?)`
      )
      .bind(userId, nowISO())
      .run();
  } catch (e) {
    console.error('oauth subscription:', e);
  }

  // Create default preferences
  const defaultPrefs = JSON.stringify({
    theme: 'system',
    fontSize: 16,
    autoSave: true,
    saveInterval: 60,
    saveMode: 'unspecified',
    autoSaveNotify: true,
    redirectBehavior: 'landing',
    time: { seconds: 0, unit: 'seconds' },
  });
  try {
    await db
      .prepare(
        `INSERT INTO preferences (username, preferences, created_at, updated_at)
         VALUES (?, ?, ?, ?)`
      )
      .bind(username, defaultPrefs, nowISO(), nowISO())
      .run();
  } catch (e) {
    console.error('oauth preferences:', e);
  }

  return userId;
}

async function finalizeLogin(c: any, userId: number, username: string, email: string): Promise<void> {
  const sessionId = generateSessionId();
  await c.env.KV.put(
    `session:${sessionId}`,
    JSON.stringify({ user_id: userId, username, email, created_at: Date.now() }),
    { expirationTtl: SESSION_TTL_SECONDS }
  );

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

  try {
    const ip = getClientIP(c);
    const ua = getUserAgent(c);
    await c.env.DB.prepare(
      `UPDATE users SET
         last_login_at = ?, last_login_ip = ?, last_user_agent = ?,
         last_activity = ?, last_activity_at = ?,
         login_count = login_count + 1
       WHERE id = ?`
    )
      .bind(nowISO(), ip, ua, nowISO(), nowISO(), userId)
      .run();
  } catch {}
}

/* ============================================================
   Fetch helpers for OAuth providers
   ============================================================ */

async function exchangeCode(
  config: OAuthConfig,
  code: string,
  redirectUri: string,
  provider: string
): Promise<string | null> {
  try {
    let url: string;
    let body: string;
    const headers: Record<string, string> = {
      'Accept': 'application/json',
      'User-Agent': 'TicoCode/1.0',
    };

    if (provider === 'google') {
      url = config.tokenUrl;
      body = new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString();
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (provider === 'facebook') {
      const params = new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
      });
      url = `${config.tokenUrl}?${params.toString()}`;
      body = '';
    } else if (provider === 'github') {
      url = config.tokenUrl;
      body = new URLSearchParams({
        code,
        client_id: config.clientId,
        client_secret: config.clientSecret,
        redirect_uri: redirectUri,
      }).toString();
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else {
      return null;
    }

    const init: RequestInit = { method: 'GET', headers };
    if (provider === 'github') {
      init.method = 'POST';
      init.body = body;
    } else if (provider === 'google') {
      init.method = 'POST';
      init.body = body;
    }

    const res = await fetch(url, init);
    if (!res.ok) {
      console.error(`token exchange failed (${provider}): ${res.status}`);
      return null;
    }
    const data: any = await res.json();
    if (!data || !data.access_token) {
      console.error(`no access_token in response (${provider})`);
      return null;
    }
    return data.access_token;
  } catch (e: any) {
    console.error(`token exchange error (${provider}):`, e);
    return null;
  }
}

async function fetchGoogleProfile(accessToken: string): Promise<OAuthProfile | null> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    if (!data.sub || !data.email) return null;
    if (data.email_verified === false) return null;
    return {
      oauthId: String(data.sub),
      email: String(data.email).toLowerCase().trim(),
      name: data.name || undefined,
    };
  } catch {
    return null;
  }
}

async function fetchFacebookProfile(accessToken: string): Promise<OAuthProfile | null> {
  try {
    const params = new URLSearchParams({
      fields: 'id,name,email',
      access_token: accessToken,
    });
    const res = await fetch(`https://graph.facebook.com/me?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    if (!data.id) return null;
    if (!data.email) return null;
    return {
      oauthId: String(data.id),
      email: String(data.email).toLowerCase().trim(),
      name: data.name || undefined,
    };
  } catch {
    return null;
  }
}

async function fetchGitHubProfile(accessToken: string): Promise<OAuthProfile | null> {
  try {
    const userRes = await fetch('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'TicoCode/1.0',
      },
    });
    if (!userRes.ok) return null;
    const user: any = await userRes.json();
    if (!user.id) return null;

    let email = '';
    try {
      const emailRes = await fetch('https://api.github.com/user/emails', {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'TicoCode/1.0',
        },
      });
      if (emailRes.ok) {
        const emails: any[] = await emailRes.json();
        if (Array.isArray(emails)) {
          const primary = emails.find((e) => e.primary && e.verified);
          const anyVerified = emails.find((e) => e.verified);
          if (primary) email = primary.email;
          else if (anyVerified) email = anyVerified.email;
        }
      }
    } catch {}

    if (!email) return null;
    if (!isValidEmail(email)) return null;

    return {
      oauthId: String(user.id),
      email: email.toLowerCase().trim(),
      name: user.name || undefined,
      username: user.login || undefined,
    };
  } catch {
    return null;
  }
}

/* ============================================================
   Routes
   ============================================================ */

oauth.get('/:provider/start', async (c) => {
  const provider = c.req.param('provider');

  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    return c.text('مزود غير مدعوم', 400);
  }

  if (c.get('user')) {
    return c.redirect('/dashboard');
  }

  const redirect = c.req.query('redirect') || 'login';
  const returnPath = getReturnPath(redirect);

  const config = getProviderConfig(c.env, provider);
  if (!config) {
    return redirectWithError(returnPath, 'not_configured', provider);
  }

  const state = generateState();
  try {
    await c.env.KV.put(
      `oauth:state:${state}`,
      JSON.stringify({
        provider,
        redirect_page: returnPath,
        created_at: Date.now(),
      }),
      { expirationTtl: STATE_TTL_SECONDS }
    );
  } catch (e: any) {
    console.error('state store error:', e);
    return redirectWithError(returnPath, 'provider_error', provider);
  }

  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: getRedirectUri(c.env, provider),
    response_type: 'code',
    scope: config.scope,
    state,
  });

  if (config.extraAuthParams) {
    for (const [k, v] of Object.entries(config.extraAuthParams)) {
      params.set(k, v);
    }
  }

  return c.redirect(`${config.authUrl}?${params.toString()}`);
});

oauth.get('/:provider/callback', async (c) => {
  const provider = c.req.param('provider');

  if (!SUPPORTED_PROVIDERS.includes(provider)) {
    return c.text('مزود غير مدعوم', 400);
  }

  const error = c.req.query('error');
  const errorReason = c.req.query('error_reason') || '';
  const errorDesc = c.req.query('error_description') || '';

  const code = c.req.query('code');
  const state = c.req.query('state');

  if (!code || !state) {
    return redirectWithError('/login', 'invalid_request', provider);
  }

  let stateData: any = null;
  try {
    const raw = await c.env.KV.get(`oauth:state:${state}`, 'json');
    stateData = raw;
    await c.env.KV.delete(`oauth:state:${state}`);
  } catch (e: any) {
    console.error('state validate error:', e);
    return redirectWithError('/login', 'invalid_state', provider);
  }

  if (!stateData || stateData.provider !== provider) {
    return redirectWithError('/login', 'invalid_state', provider);
  }

  const returnPath = typeof stateData.redirect_page === 'string'
    ? stateData.redirect_page
    : '/login';

  if (error) {
    if (error === 'access_denied' || errorReason === 'user_denied' || errorDesc.includes('denied')) {
      return redirectWithCancel(returnPath, provider);
    }
    return redirectWithError(returnPath, 'provider_error', provider);
  }

  const config = getProviderConfig(c.env, provider);
  if (!config) {
    return redirectWithError(returnPath, 'not_configured', provider);
  }

  const accessToken = await exchangeCode(
    config,
    code,
    getRedirectUri(c.env, provider),
    provider
  );
  if (!accessToken) {
    return redirectWithError(returnPath, 'token_exchange_failed', provider);
  }

  let profile: OAuthProfile | null = null;
  if (provider === 'google') profile = await fetchGoogleProfile(accessToken);
  else if (provider === 'facebook') profile = await fetchFacebookProfile(accessToken);
  else if (provider === 'github') profile = await fetchGitHubProfile(accessToken);

  if (!profile) {
    return redirectWithError(returnPath, 'email_not_available', provider);
  }

  const result = await findOrCreateOAuthUser(c.env, provider, profile);
  if (!result.success) {
    return redirectWithError(returnPath, result.error, provider);
  }

  if (result.isNew) {
    const token = generateState();
    const pending: PendingOAuth = { provider, oauthId: profile.oauthId, email: profile.email };
    await c.env.KV.put(`oauth:pending:${token}`, JSON.stringify(pending), { expirationTtl: PENDING_TTL_SECONDS });
    setCookie(c, PENDING_COOKIE, token, {
      maxAge: PENDING_TTL_SECONDS,
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    });
    const q = new URLSearchParams({ oauth_setup: '1', oauth_username: result.suggested });
    return c.redirect(`/signup?${q.toString()}`);
  }

  // من صفحة إنشاء الحساب: الحساب موجود، فلا ندخله من هنا بل نوجّهه لصفحة الدخول
  if (returnPath === '/signup') return c.redirect('/signup?oauth_exists=1');

  await finalizeLogin(c, result.userId, result.username, result.email);

  try {
    await c.env.DB.prepare(
      'INSERT INTO user_activity_log (user_id, action, details, ip_address, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
      .bind(
        result.userId,
        'oauth_login',
        JSON.stringify({ provider, is_new: false }),
        getClientIP(c),
        getUserAgent(c),
        nowISO()
      )
      .run();
  } catch {}

  return redirectToSuccess();
});

/* ============================================================
   POST /api/oauth/complete — إنهاء إعداد الحساب
   ============================================================ */
oauth.post('/complete', async (c) => {
  const body: any = await c.req.json().catch(() => ({}));
  const username = String(body.username || '').trim();
  const password = String(body.password || '');

  const token = getCookie(c, PENDING_COOKIE);
  const pending = token ? await c.env.KV.get<PendingOAuth>(`oauth:pending:${token}`, 'json') : null;
  if (!pending) return fail(c, 'انتهت جلسة الإعداد، أعد التسجيل عبر مزوّد الخدمة', 400, { code: 'setup_expired' });

  if (!isValidUsername(username)) return fail(c, 'اسم المستخدم غير صالح', 400, { code: 'invalid_username' });
  const rule = isValidPassword(password);
  if (!rule.valid) return fail(c, rule.message || 'كلمة المرور ضعيفة', 400, { code: 'invalid_password' });
  if (password !== String(body.confirm_password || '')) return fail(c, 'كلمتا المرور غير متطابقتين', 400, { code: 'password_mismatch' });
  if (!body.accept_terms || !body.accept_privacy) return fail(c, 'يجب الموافقة على الشروط', 400, { code: 'terms_required' });

  const ip = getClientIP(c);
  if (!(await checkSignupRateLimit(c.env, ip)).allowed) {
    return fail(c, 'تجاوزت الحد الأقصى لإنشاء الحسابات خلال 24 ساعة', 429, { code: 'signup_rate_limited' });
  }

  const emailTaken = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').bind(pending.email).first();
  if (emailTaken) return fail(c, 'البريد مسجل بالفعل، سجّل الدخول', 409, { code: 'email_taken' });
  const nameTaken =
    (await c.env.DB.prepare('SELECT id FROM users WHERE username = ? LIMIT 1').bind(username).first()) ||
    (await c.env.DB.prepare('SELECT id FROM projects WHERE owner = ? LIMIT 1').bind(username).first());
  if (nameTaken) return fail(c, 'اسم المستخدم مستخدم بالفعل', 409, { code: 'username_taken' });

  const userId = await createOAuthUser(c.env, pending, username, password);
  if (!userId) return fail(c, 'تعذر إنشاء الحساب', 500, { code: 'server_error' });

  await c.env.KV.delete(`oauth:pending:${token}`);
  clearCookie(c, PENDING_COOKIE, { path: '/' });
  await recordSignupAttempt(c.env, ip, pending.email);
  await finalizeLogin(c, userId, username, pending.email);
  return success(c, { message: 'تم إعداد الحساب' });
});

/* ============================================================
   Backward compatibility
   ============================================================ */

function makeCompatHandler(provider: string) {
  return async (c: any) => {
    const action = c.req.query('action') || 'start';
    const params = new URL(c.req.url).searchParams;
    params.delete('action');
    const qs = params.toString();
    const target = `/api/oauth/${provider}/${action}${qs ? '?' + qs : ''}`;
    return c.redirect(target);
  };
}

oauth.get('/google.php', makeCompatHandler('google'));
oauth.get('/facebook.php', makeCompatHandler('facebook'));
oauth.get('/github.php', makeCompatHandler('github'));

export default oauth;