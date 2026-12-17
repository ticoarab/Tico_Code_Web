/**
 * src/routes/presence.ts
 * نظام "النشاط" الحقيقي: المستخدم داخل صفحة المحرر أو لوحة التحكم الآن (وليس مجرد جلسة صالحة).
 *
 * العميل (لوحة التحكم والمحرر) يرسل نبضة كل 30 ثانية فقط عندما تكون الصفحة ظاهرة ومركَّز عليها.
 * الخادم يحفظها في KV لمدة 75 ثانية، فإذا توقفت النبضات (أُغلقت الصفحة / اختفى التبويب) يصبح المستخدم "غير نشط".
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAuth, type AuthUser } from '../middleware/auth';
import { nowISO } from '../lib/helpers';

type PresenceContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const presence = new Hono<PresenceContext>();

export const PRESENCE_TTL_SECONDS = 75;
const PAGES = ['dashboard', 'editor'];

export interface PresenceRecord {
  page: string;
  ts: number;
  project?: string | null;
}

presence.post('/ping', requireAuth, async (c) => {
  const me = c.get('user')!;
  let body: any = {};
  try {
    body = await c.req.json();
  } catch {}

  const page = PAGES.includes(String(body.page)) ? String(body.page) : 'dashboard';
  const project = body.project ? String(body.project).substring(0, 120) : null;
  const rec: PresenceRecord = { page, ts: Date.now(), project };

  try {
    await c.env.KV.put(`presence:${me.user_id}`, JSON.stringify(rec), { expirationTtl: PRESENCE_TTL_SECONDS });

    // تحديث آخر نشاط في قاعدة البيانات مرة كل دقيقة على الأكثر
    const gate = `presence_db:${me.user_id}`;
    const seen = await c.env.KV.get(gate);
    if (!seen) {
      await c.env.KV.put(gate, '1', { expirationTtl: 60 });
      await c.env.DB.prepare('UPDATE users SET last_activity_at = ?, last_activity = ? WHERE id = ?')
        .bind(nowISO(), page, me.user_id)
        .run();
    }
  } catch (e) {
    console.error('presence ping:', e);
    return fail(c, 'تعذر تسجيل النشاط', 500);
  }
  return success(c, { ttl: PRESENCE_TTL_SECONDS });
});

/** يقرأ كل المتصلين الآن: userId → سجل النشاط (يستخدمه المشرف) */
export async function readPresenceMap(env: Env): Promise<Map<number, PresenceRecord>> {
  const map = new Map<number, PresenceRecord>();
  try {
    let cursor: string | undefined = undefined;
    for (let i = 0; i < 10; i++) {
      const list: any = await env.KV.list({ prefix: 'presence:', cursor });
      await Promise.all(
        list.keys.map(async (k: any) => {
          const id = parseInt(String(k.name).substring('presence:'.length), 10);
          if (!Number.isFinite(id)) return;
          try {
            const rec = (await env.KV.get(k.name, 'json')) as PresenceRecord | null;
            if (rec) map.set(id, rec);
          } catch {}
        })
      );
      if (list.list_complete) break;
      cursor = list.cursor;
      if (!cursor) break;
    }
  } catch (e) {
    console.error('readPresenceMap:', e);
  }
  return map;
}

export default presence;