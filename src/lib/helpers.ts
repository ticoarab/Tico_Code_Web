/**
 * src/lib/helpers.ts
 * دوال مساعدة مشتركة
 */
import type { Context } from 'hono';

export function getClientIP(c: Context): string {
  const cfIP = c.req.header('CF-Connecting-IP');
  if (cfIP) return cfIP;

  const xff = c.req.header('X-Forwarded-For');
  if (xff) {
    const first = xff.split(',')[0].trim();
    if (first) return first;
  }

  const realIP = c.req.header('X-Real-IP');
  if (realIP) return realIP;

  return '0.0.0.0';
}

export function getUserAgent(c: Context): string {
  return (c.req.header('User-Agent') || '').substring(0, 500);
}

export interface DeviceInfo {
  browser: string;
  os: string;
  device: string;
}

export function parseUserAgent(ua: string): DeviceInfo {
  const result: DeviceInfo = {
    browser: 'Unknown',
    os: 'Unknown',
    device: 'Desktop',
  };

  if (/Edg\/([0-9.]+)/.test(ua)) result.browser = 'Edge';
  else if (/OPR\/([0-9.]+)/.test(ua) || /Opera\/([0-9.]+)/.test(ua)) result.browser = 'Opera';
  else if (/Chrome\/([0-9.]+)/.test(ua)) result.browser = 'Chrome';
  else if (/Firefox\/([0-9.]+)/.test(ua)) result.browser = 'Firefox';
  else if (/Version\/([0-9.]+).*Safari/.test(ua)) result.browser = 'Safari';

  if (/Windows NT 10/.test(ua)) result.os = 'Windows 10/11';
  else if (/Windows NT/.test(ua)) result.os = 'Windows';
  else if (/Mac OS X/.test(ua)) result.os = 'macOS';
  else if (/Android/.test(ua)) result.os = 'Android';
  else if (/iPhone|iPad/.test(ua)) result.os = 'iOS';
  else if (/Linux/.test(ua)) result.os = 'Linux';

  if (/iPad/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua))) {
    result.device = 'Tablet';
  } else if (/Mobile/.test(ua) || /iPhone/.test(ua)) {
    result.device = 'Mobile';
  }

  return result;
}

export function generateSessionId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function nowISO(): string {
  return new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
}

export function addSeconds(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
}