/**
 * src/routes/public.ts
 * endpoints عامة: health, db-test, get-stats
 */
import { Hono } from 'hono';
import type { Env } from '../types';

const publicRoutes = new Hono<{ Bindings: Env }>();

publicRoutes.get('/health', (c) => {
  return c.json({
    success: true,
    status: 'healthy',
    version: c.env.APP_VERSION,
    environment: c.env.APP_ENV,
    timestamp: new Date().toISOString(),
  });
});

publicRoutes.get('/db-test', async (c) => {
  try {
    const result = await c.env.DB.prepare('SELECT 1 as ok').first<{ ok: number }>();
    return c.json({ success: true, db: result?.ok === 1 ? 'connected' : 'unexpected' });
  } catch (e: any) {
    return c.json({ success: false, error: e.message }, 500);
  }
});

publicRoutes.get('/get-stats', async (c) => {
  try {
    const usersRow = await c.env.DB.prepare('SELECT COUNT(*) as c FROM users').first<{ c: number }>();
    const projectsRow = await c.env.DB.prepare('SELECT COUNT(*) as c FROM projects').first<{ c: number }>();
    const filesRow = await c.env.DB.prepare('SELECT COUNT(*) as c FROM project_files').first<{ c: number }>();
    return c.json({
      success: true,
      stats: {
        users: usersRow?.c || 0,
        projects: projectsRow?.c || 0,
        files: filesRow?.c || 0,
      },
    });
  } catch (e: any) {
    return c.json({ success: false, message: 'تعذر جلب الإحصائيات' }, 500);
  }
});

export default publicRoutes;