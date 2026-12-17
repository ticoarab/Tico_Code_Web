export interface Env {
  DB: D1Database;
  R2: R2Bucket;
  KV: KVNamespace;
  ASSETS: Fetcher;
  RATE_LIMITER: DurableObjectNamespace;
  LOGIN_TRACKER: DurableObjectNamespace;

  APP_ENV: string;
  APP_VERSION: string;
  APP_BASE_URL: string;

  JWT_SECRET: string;
  PASSWORD_PEPPER: string;
  RESEND_API_KEY: string;
  RESEND_FROM_EMAIL: string;
  RESEND_FROM_NAME: string;
  RESEND_TO_EMAIL: string;

  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  FACEBOOK_CLIENT_ID?: string;
  FACEBOOK_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;

  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PUBLISHABLE_KEY?: string;

  ALLOWED_ORIGINS?: string;
}

export interface UserRecord {
  id: number;
  username: string;
  email: string;
  password_hash: string;
  is_admin: number;
  created_at: string;
  last_login_at: string | null;
  last_login_ip: string | null;
  last_user_agent: string | null;
  last_activity: string | null;
  last_activity_at: string | null;
  oauth_provider: string | null;
  oauth_id: string | null;
}

export interface SessionRecord {
  id: number;
  user_id: number;
  session_token: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
  last_activity: string;
}

export interface JWTPayload {
  user_id: number;
  username: string;
  email: string;
  iat: number;
  exp: number;
}

export type PlanType = 'free' | 'pro' | 'business';
export type BillingCycle = 'monthly' | 'yearly';
export type SubscriptionStatus = 'active' | 'cancelled' | 'expired' | 'pending';