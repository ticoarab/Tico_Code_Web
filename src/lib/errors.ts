import type { Context } from 'hono';

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, message: string, code = 'api_error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function jsonResponse(
  c: Context,
  data: Record<string, unknown>,
  status = 200
): Response {
  return c.json(data, status as any);
}

export function success(c: Context, data: Record<string, unknown> = {}, status = 200): Response {
  return c.json({ success: true, ...data }, status as any);
}

export function fail(
  c: Context,
  message: string,
  status = 400,
  extra: Record<string, unknown> = {}
): Response {
  return c.json({ success: false, message, ...extra }, status as any);
}