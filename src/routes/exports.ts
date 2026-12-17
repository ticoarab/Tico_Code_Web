/**
 * src/routes/exports.ts
 * سجل التصديرات (HTML | APK | EXE | .ticocode)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAuth, type AuthUser } from '../middleware/auth';
import { nowISO } from '../lib/helpers';

type ExportsContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const exportsRoutes = new Hono<ExportsContext>();

const VALID_TYPES = ['html', 'apk', 'exe', 'ticocode', 'folder'];
const VALID_STATUSES = ['success', 'failed', 'pending'];

/* ============================================================
   GET /api/exports/log
   ============================================================ */
exportsRoutes.get('/log', requireAuth, async (c) => {
  const me = c.get('user')!;
  const limit = Math.min(200, Math.max(1, (parseInt(c.req.query('limit') || '50', 10) || 50)));

  try {
    const rows = await c.env.DB.prepare(
      `SELECT id, project_id, project_name, type, file_size, file_name,
              status, error_message, created_at
       FROM exports_log WHERE user_id = ?
       ORDER BY id DESC LIMIT ${limit}`
    )
      .bind(me.user_id)
      .all();

    return success(c, {
      exports: rows.results || [],
      count: (rows.results || []).length,
    });
  } catch (e: any) {
    console.error('exports log:', e);
    return fail(c, 'تعذر جلب السجل', 500);
  }
});

/* ============================================================
   POST /api/exports/log
   Body: { project_id?, project_name, type, file_size?, file_name?, status?, error_message? }
   ============================================================ */
exportsRoutes.post('/log', requireAuth, async (c) => {
  const me = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const projectId = body.project_id ? parseInt(body.project_id, 10) : null;
  const projectName = String(body.project_name || '').substring(0, 200);
  const type = String(body.type || '').toLowerCase();
  const fileSize = parseInt(body.file_size, 10) || 0;
  const fileName = String(body.file_name || '').substring(0, 200);
  const status = String(body.status || 'success').toLowerCase();
  const errorMessage = body.error_message ? String(body.error_message).substring(0, 500) : null;

  if (!VALID_TYPES.includes(type)) {
    return fail(c, `type يجب أن يكون واحداً من: ${VALID_TYPES.join(', ')}`, 400);
  }
  if (!VALID_STATUSES.includes(status)) {
    return fail(c, `status يجب أن يكون واحداً من: ${VALID_STATUSES.join(', ')}`, 400);
  }

  try {
    const result = await c.env.DB.prepare(
      `INSERT INTO exports_log
       (user_id, project_id, project_name, type, file_size, file_name, status, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(me.user_id, projectId, projectName, type, fileSize, fileName, status, errorMessage, nowISO())
      .run();

    return success(c, {
      message: 'تم تسجيل التصدير',
      id: result.meta.last_row_id,
    });
  } catch (e: any) {
    console.error('exports log insert:', e);
    return fail(c, 'تعذر التسجيل', 500);
  }
});

export default exportsRoutes;