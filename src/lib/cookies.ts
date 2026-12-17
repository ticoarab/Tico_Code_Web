/**
 * src/lib/cookies.ts
 * Cookie helpers for Hono/Workers
 */
import type { Context } from 'hono';

export interface CookieOptions {
  maxAge?: number;
  path?: string;
  domain?: string;
  secure?: boolean;
  httpOnly?: boolean;
  sameSite?: 'Strict' | 'Lax' | 'None';
}

export function setCookie(
  c: Context,
  name: string,
  value: string,
  options: CookieOptions = {}
): void {
  const parts: string[] = [`${name}=${encodeURIComponent(value)}`];

  if (options.maxAge !== undefined) {
    parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  }
  parts.push(`Path=${options.path || '/'}`);
  if (options.domain) parts.push(`Domain=${options.domain}`);
  if (options.secure !== false) parts.push('Secure');
  if (options.httpOnly !== false) parts.push('HttpOnly');
  parts.push(`SameSite=${options.sameSite || 'Lax'}`);

  c.header('Set-Cookie', parts.join('; '), { append: true });
}

export function clearCookie(
  c: Context,
  name: string,
  options: CookieOptions = {}
): void {
  setCookie(c, name, '', {
    ...options,
    maxAge: 0,
  });
}

export function getCookie(c: Context, name: string): string | null {
  const cookieHeader = c.req.header('Cookie') || '';
  if (!cookieHeader) return null;

  const pattern = new RegExp(`(?:^|;\\s*)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}=([^;]*)`);
  const match = cookieHeader.match(pattern);
  if (!match) return null;

  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}