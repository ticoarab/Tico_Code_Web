export class RateLimiter implements DurableObject {
  private state: DurableObjectState;

  constructor(state: DurableObjectState, env: any) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const limit = parseInt(url.searchParams.get('limit') || '60', 10);
    const windowSec = parseInt(url.searchParams.get('window') || '60', 10);

    const now = Math.floor(Date.now() / 1000);
    const key = url.searchParams.get('key') || 'default';

    const stored = await this.state.storage.get<{ count: number; resetAt: number }>(key);

    if (!stored || stored.resetAt <= now) {
      const fresh = { count: 1, resetAt: now + windowSec };
      await this.state.storage.put(key, fresh);
      return Response.json({ allowed: true, remaining: limit - 1, resetAt: fresh.resetAt });
    }

    if (stored.count >= limit) {
      return Response.json(
        { allowed: false, remaining: 0, resetAt: stored.resetAt, retryAfter: stored.resetAt - now },
        { status: 429 }
      );
    }

    stored.count += 1;
    await this.state.storage.put(key, stored);
    return Response.json({ allowed: true, remaining: limit - stored.count, resetAt: stored.resetAt });
  }
}