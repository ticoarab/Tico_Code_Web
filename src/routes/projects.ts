/**
 * src/routes/projects.ts
 * إنشاء/قائمة/تحديث/حذف المشاريع + الملفات + الحفظ + التصدير
 * ✅ مضاف: GET /api/export-my-projects (تصدير كل المشاريع كـ JSON لتحويله إلى ZIP في المتصفح)
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { requireAuth, type AuthUser } from '../middleware/auth';
import { nowISO } from '../lib/helpers';

type ProjectContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const projects = new Hono<ProjectContext>();

const MAX_PROJECT_NAME = 80;
const MAX_PROJECT_DESC = 400;
const MAX_FILE_SIZE = 5 * 1024 * 1024;

function getPlanLimits(plan: string): { maxProjects: number } {
  if (plan === 'business') return { maxProjects: -1 };
  if (plan === 'pro') return { maxProjects: 100 };  // ✅ كان 50
  return { maxProjects: 20 };                        // ✅ كان 10
}

async function getUserPlan(env: Env, userId: number): Promise<string> {
  try {
    const row = await env.DB.prepare(
      'SELECT plan, status, next_payment_at FROM subscriptions WHERE user_id = ? LIMIT 1'
    )
      .bind(userId)
      .first<{ plan: string; status: string; next_payment_at: string | null }>();
    if (!row) return 'free';

    if (row.status === 'active') return row.plan || 'free';

    // ✅ جديد: cancelled لكن في الفترة المدفوعة
    if (row.status === 'cancelled' && row.next_payment_at) {
      const nextMs = new Date(row.next_payment_at).getTime();
      if (Number.isFinite(nextMs) && nextMs > Date.now()) {
        return row.plan || 'free';
      }
    }

    return 'free';
  } catch {
    return 'free';
  }
}

const ARABIC_MAP: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'i', 'آ': 'a', 'ء': 'e', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'j', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'dh', 'ر': 'r', 'ز': 'z', 'س': 's',
  'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a', 'غ': 'gh', 'ف': 'f',
  'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n', 'ه': 'h', 'و': 'w', 'ي': 'y',
  'ى': 'a', 'ة': 'h', 'ئ': 'e', 'ؤ': 'o', '٠': '0', '١': '1', '٢': '2', '٣': '3',
  '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

function transliterate(input: string): string {
  let out = '';
  for (const ch of input) {
    if (ARABIC_MAP[ch] !== undefined) out += ARABIC_MAP[ch];
    else if (/[a-zA-Z0-9]/.test(ch)) out += ch.toLowerCase();
    else if (ch === ' ' || ch === '-' || ch === '_') out += '_';
  }
  return out;
}

function generateIdentifier(name: string): string {
  let base = transliterate(name).replace(/[^a-z0-9_]/g, '');
  base = base.replace(/_+/g, '_').replace(/^_|_$/g, '');
  if (base === '') base = 'project';
  if (base.length > 30) base = base.substring(0, 30);
  const rand = crypto.getRandomValues(new Uint8Array(4));
  const suffix = Array.from(rand).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${base}_${suffix}`;
}

const DEFAULT_FILES: Record<string, string> = {
  'index.html': `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>صفحتي</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>
    <h1>مرحباً بك في تيكو كود</h1>
    <p>ابدأ بتحرير هذا الملف.</p>
    <script src="script.js"><\/script>
</body>
</html>`,
  'style.css': `body {
    font-family: "Tajawal", sans-serif;
    background: #f5f9fe;
    color: #0a1a2b;
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100vh;
    margin: 0;
    flex-direction: column;
    text-align: center;
}
h1 { color: #0b3b5c; font-size: 2.5rem; }
p { color: #3a536b; font-size: 1.2rem; }`,
  'script.js': `console.log("مرحباً من تيكو كود!");
document.addEventListener("DOMContentLoaded", function() {
    document.querySelector("h1").style.color = "#00a8cc";
});`,
};

function safeFileName(name: string): string {
  return name.replace(/[^\w\-. ]/g, '_').substring(0, 200);
}

function safeDownloadName(name: string): string {
  return name.replace(/[^\w\u0600-\u06FF\-]/g, '_').substring(0, 100);
}

function sanitizeFolderName(name: string): string {
  return (name || 'project')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .substring(0, 60) || 'project';
}

/* ============================================================
   POST /api/create-project
   ============================================================ */

projects.post('/create-project', requireAuth, async (c) => {
  const user = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const projectName = String(body.project_name || '').trim();
  const projectDescription = String(body.project_description || '').trim();
  // علامة المصدر (للمشاريع المستوردة) — قيم محددة فقط
  const projectSource = body.source === 'import' ? 'import' : null;
  const rawExt = String(body.source_ext || '').toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 8);
  const projectSourceExt = projectSource ? (rawExt || 'html') : null;

  if (!projectName) {
    return fail(c, 'اسم المشروع مطلوب', 400, { code: 'missing_name' });
  }
  if ([...projectName].length < 2) {
    return fail(c, 'اسم المشروع يجب أن يكون حرفين على الأقل', 400, { code: 'name_too_short' });
  }
  if ([...projectName].length > MAX_PROJECT_NAME) {
    return fail(c, `اسم المشروع يجب ألا يتجاوز ${MAX_PROJECT_NAME} حرفاً`, 400, { code: 'name_too_long' });
  }
  if ([...projectDescription].length > MAX_PROJECT_DESC) {
    return fail(c, `الوصف يجب ألا يتجاوز ${MAX_PROJECT_DESC} حرفاً`, 400, { code: 'desc_too_long' });
  }

  const plan = await getUserPlan(c.env, user.user_id);
  const limits = getPlanLimits(plan);

  try {
    const countRow = await c.env.DB.prepare(
      'SELECT COUNT(*) as c FROM projects WHERE owner = ?'
    )
      .bind(user.username)
      .first<{ c: number }>();
    const currentCount = countRow?.c || 0;

    if (limits.maxProjects !== -1 && currentCount >= limits.maxProjects) {
      return fail(
        c,
        `وصلت للحد الأقصى لمشاريع خطتك (${limits.maxProjects} مشروع)`,
        403,
        { code: 'project_limit_reached', limit: limits.maxProjects, current: currentCount }
      );
    }
  } catch (e: any) {
    console.error('project count:', e);
    return fail(c, 'خطأ في التحقق من الحدود', 500);
  }

  try {
    const dup = await c.env.DB.prepare(
      'SELECT id FROM projects WHERE owner = ? AND LOWER(TRIM(project_name)) = LOWER(?) LIMIT 1'
    )
      .bind(user.username, projectName)
      .first();
    if (dup) {
      return fail(c, 'يوجد لديك مشروع بنفس الاسم بالفعل', 409, {
        code: 'duplicate_project_name',
      });
    }
  } catch (e: any) {
    console.error('dup check:', e);
  }

  let identifier = generateIdentifier(projectName);

  try {
    const exists = await c.env.DB.prepare(
      'SELECT id FROM projects WHERE project_identifier = ? LIMIT 1'
    )
      .bind(identifier)
      .first();
    if (exists) {
      identifier = `${identifier}_${Math.floor(Math.random() * 9999)}`;
    }
  } catch {}

  let projectId: number;
  try {
    const insertResult = await c.env.DB.prepare(
      `INSERT INTO projects (project_name, project_description, project_identifier, owner, source, source_ext, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(projectName, projectDescription, identifier, user.username, projectSource, projectSourceExt, nowISO(), nowISO())
      .run();

    projectId = insertResult.meta.last_row_id as number;
    if (!projectId) throw new Error('No last_row_id');
  } catch (e: any) {
    console.error('insert project:', e);
    return fail(c, 'تعذر إنشاء المشروع', 500);
  }

  try {
    const fileStmt = c.env.DB.prepare(
      'INSERT INTO project_files (project_id, file_name, file_content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    );
    for (const [fileName, content] of Object.entries(DEFAULT_FILES)) {
      await fileStmt.bind(projectId, fileName, content, nowISO(), nowISO()).run();
    }

    await c.env.DB.prepare(
      'INSERT INTO project_stats (project_id, open_count, export_count) VALUES (?, 0, 0)'
    )
      .bind(projectId)
      .run();
  } catch (e: any) {
    console.error('insert default files:', e);
  }

  return success(c, {
    message: 'تم إنشاء المشروع بنجاح',
    project: {
      id: projectId,
      project_name: projectName,
      project_description: projectDescription,
      project_identifier: identifier,
      owner: user.username,
      source: projectSource,
      source_ext: projectSourceExt,
      created_at: nowISO(),
    },
  });
});

/* ============================================================
   GET /api/get-projects
   ============================================================ */

projects.get('/get-projects', requireAuth, async (c) => {
  const user = c.get('user')!;

  try {
    const rows = await c.env.DB.prepare(
      `SELECT p.id, p.project_name, p.project_description, p.project_identifier, p.owner,
              p.created_at, p.last_saved_at, p.source, p.source_ext, p.is_banned,
              ps.last_opened_at AS last_opened_at, ps.open_count AS open_count
       FROM projects p
       LEFT JOIN project_stats ps ON ps.project_id = p.id
       WHERE p.owner = ?
       ORDER BY p.created_at DESC`
    )
      .bind(user.username)
      .all();

    const list = (rows.results || []).map((p: any) => ({
      id: p.id,
      project_name: p.project_name,
      project_description: p.project_description || '',
      project_identifier: p.project_identifier,
      owner: p.owner,
      created_at: p.created_at,
      last_saved_at: p.last_saved_at || null,
      last_opened_at: p.last_opened_at || null,
      open_count: p.open_count || 0,
      source: p.source || null,
      source_ext: p.source_ext || null,
      is_banned: p.is_banned === 1,
    }));

    return success(c, {
      projects: list,
      count: list.length,
    });
  } catch (e: any) {
    console.error('get-projects:', e);
    return fail(c, 'تعذر جلب المشاريع', 500);
  }
});

/* ============================================================
   GET /api/get-files?project=IDENTIFIER
   ============================================================ */

projects.get('/get-files', requireAuth, async (c) => {
  const user = c.get('user')!;
  const identifier = String(c.req.query('project') || '').trim();

  if (!identifier) {
    return fail(c, 'معرف المشروع مفقود', 400);
  }

  try {
    const project = await c.env.DB.prepare(
      `SELECT id, project_name, project_description, created_at, last_saved_at, is_banned, ban_reason
       FROM projects
       WHERE project_identifier = ? AND owner = ?
       LIMIT 1`
    )
      .bind(identifier, user.username)
      .first<any>();

    if (!project) {
      return fail(c, 'المشروع غير موجود أو لا يخصك', 403);
    }
    if (project.is_banned === 1) {
      return fail(c, 'هذا المشروع محظور من قبل الإدارة ولا يمكن فتحه', 403, {
        code: 'project_banned',
        reason: project.ban_reason || null,
      });
    }

    const filesRows = await c.env.DB.prepare(
      'SELECT file_name, file_content FROM project_files WHERE project_id = ?'
    )
      .bind(project.id)
      .all();

    const files: Record<string, string> = {};
    for (const f of filesRows.results || []) {
      files[(f as any).file_name] = (f as any).file_content;
    }

    try {
      await c.env.DB.prepare(
        'UPDATE project_stats SET last_opened_at = ? WHERE project_id = ?'
      )
        .bind(nowISO(), project.id)
        .run();
      await c.env.DB.prepare(
        'UPDATE project_stats SET open_count = open_count + 1 WHERE project_id = ?'
      )
        .bind(project.id)
        .run();
    } catch {}

    return success(c, {
      project_name: project.project_name,
      project_description: project.project_description || '',
      project_identifier: identifier,
      created_at: project.created_at,
      last_saved_at: project.last_saved_at || null,
      files,
    });
  } catch (e: any) {
    console.error('get-files:', e);
    return fail(c, 'تعذر جلب الملفات', 500);
  }
});

/* ============================================================
   POST /api/save-file
   ============================================================ */

projects.post('/save-file', requireAuth, async (c) => {
  const user = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const identifier = String(body.project_identifier || '').trim();
  const fileName = String(body.file_name || '').trim();
  const fileContent = String(body.file_content ?? '');

  if (!identifier || !fileName) {
    return fail(c, 'بيانات غير كاملة', 400);
  }
  if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
    return fail(c, 'اسم ملف غير صالح', 400);
  }
  if (fileContent.length > MAX_FILE_SIZE) {
    return fail(c, 'حجم الملف كبير جداً (حد 5 ميجابايت)', 413);
  }

  try {
    const project = await c.env.DB.prepare(
      'SELECT id, is_banned FROM projects WHERE project_identifier = ? AND owner = ? LIMIT 1'
    )
      .bind(identifier, user.username)
      .first<{ id: number; is_banned: number }>();
    if (project && project.is_banned === 1) {
      return fail(c, 'هذا المشروع محظور من قبل الإدارة', 403, { code: 'project_banned' });
    }

    if (!project) {
      return fail(c, 'المشروع غير موجود أو لا يخصك', 403);
    }

    const existing = await c.env.DB.prepare(
      'SELECT id FROM project_files WHERE project_id = ? AND file_name = ? LIMIT 1'
    )
      .bind(project.id, fileName)
      .first<{ id: number }>();

    if (existing) {
      await c.env.DB.prepare(
        'UPDATE project_files SET file_content = ?, updated_at = ? WHERE id = ?'
      )
        .bind(fileContent, nowISO(), existing.id)
        .run();
    } else {
      await c.env.DB.prepare(
        'INSERT INTO project_files (project_id, file_name, file_content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
      )
        .bind(project.id, fileName, fileContent, nowISO(), nowISO())
        .run();
    }

    try {
      await c.env.DB.prepare(
        'UPDATE projects SET last_saved_at = ? WHERE id = ?'
      )
        .bind(nowISO(), project.id)
        .run();
    } catch {}

    return success(c, { message: 'تم حفظ الملف بنجاح' });
  } catch (e: any) {
    console.error('save-file:', e);
    return fail(c, 'تعذر حفظ الملف', 500);
  }
});

/* ============================================================
   POST /api/update-project
   ============================================================ */

projects.post('/update-project', requireAuth, async (c) => {
  const user = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const projectId = parseInt(body.project_id, 10);
  const projectName = String(body.project_name || '').trim();
  const projectDescription = String(body.project_description || '').trim();

  if (!Number.isFinite(projectId) || projectId <= 0) {
    return fail(c, 'معرف المشروع غير صالح', 400);
  }
  if (!projectName) {
    return fail(c, 'اسم المشروع مطلوب', 400);
  }
  if ([...projectName].length > MAX_PROJECT_NAME) {
    return fail(c, 'اسم المشروع طويل جداً', 400);
  }
  if ([...projectDescription].length > MAX_PROJECT_DESC) {
    return fail(c, 'الوصف طويل جداً', 400);
  }

  try {
    const project = await c.env.DB.prepare(
      'SELECT id FROM projects WHERE id = ? AND owner = ? LIMIT 1'
    )
      .bind(projectId, user.username)
      .first();

    if (!project) {
      return fail(c, 'المشروع غير موجود أو لا يخصك', 403);
    }

    await c.env.DB.prepare(
      'UPDATE projects SET project_name = ?, project_description = ?, updated_at = ? WHERE id = ?'
    )
      .bind(projectName, projectDescription, nowISO(), projectId)
      .run();

    return success(c, { message: 'تم تحديث المشروع بنجاح' });
  } catch (e: any) {
    console.error('update-project:', e);
    return fail(c, 'تعذر تحديث المشروع', 500);
  }
});

/* ============================================================
   POST /api/delete-project
   ============================================================ */

projects.post('/delete-project', requireAuth, async (c) => {
  const user = c.get('user')!;

  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const projectId = parseInt(body.project_id, 10);
  if (!Number.isFinite(projectId) || projectId <= 0) {
    return fail(c, 'معرف المشروع غير صالح', 400);
  }

  try {
    const project = await c.env.DB.prepare(
      'SELECT id FROM projects WHERE id = ? AND owner = ? LIMIT 1'
    )
      .bind(projectId, user.username)
      .first();

    if (!project) {
      return fail(c, 'المشروع غير موجود أو لا يخصك', 403);
    }

    await c.env.DB.prepare('DELETE FROM project_files WHERE project_id = ?').bind(projectId).run();
    await c.env.DB.prepare('DELETE FROM project_stats WHERE project_id = ?').bind(projectId).run();
    await c.env.DB.prepare('DELETE FROM projects WHERE id = ? AND owner = ?').bind(projectId, user.username).run();

    return success(c, { message: 'تم حذف المشروع بنجاح' });
  } catch (e: any) {
    console.error('delete-project:', e);
    return fail(c, 'تعذر حذف المشروع', 500);
  }
});

/* ============================================================
   GET /api/get-user-stats
   ============================================================ */

projects.get('/get-user-stats', requireAuth, async (c) => {
  const user = c.get('user')!;

  try {
    const projectsCount = await c.env.DB.prepare(
      'SELECT COUNT(*) as c FROM projects WHERE owner = ?'
    )
      .bind(user.username)
      .first<{ c: number }>();

    const filesCount = await c.env.DB.prepare(
      `SELECT COUNT(*) as c FROM project_files pf
       INNER JOIN projects p ON p.id = pf.project_id
       WHERE p.owner = ?`
    )
      .bind(user.username)
      .first<{ c: number }>();

    let seconds = 0;
    try {
      const prefRow = await c.env.DB.prepare(
        'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
      )
        .bind(user.username)
        .first<{ preferences: string }>();
      if (prefRow) {
        const prefs = JSON.parse(prefRow.preferences);
        seconds = parseInt(prefs?.time?.seconds || 0, 10) || 0;
      }
    } catch {}

    return success(c, {
      stats: {
        projects: projectsCount?.c || 0,
        files: filesCount?.c || 0,
        seconds,
      },
    });
  } catch (e: any) {
    console.error('get-user-stats:', e);
    return fail(c, 'تعذر جلب الإحصائيات', 500);
  }
});

/* ============================================================
   POST /api/compile
   ============================================================ */

projects.post('/compile', requireAuth, async (c) => {
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const html = String(body.html || '');
  const css = String(body.css || '');
  const js = String(body.js || '');

  if (html === '' && css === '' && js === '') {
    return fail(c, 'لا يوجد محتوى للتجميع', 400);
  }
  if (html.length > MAX_FILE_SIZE || css.length > MAX_FILE_SIZE || js.length > MAX_FILE_SIZE) {
    return fail(c, 'حجم المحتوى كبير جداً (حد 5 ميجابايت لكل ملف)', 413);
  }

  const styleTag = `<style>\n${css}\n</style>`;
  const scriptTag = `<script>\n${js}\n</script>`;

  let fullHtml = html;

  if (fullHtml === '') {
    fullHtml =
      `<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n<meta charset="UTF-8">\n` +
      `<meta name="viewport" content="width=device-width, initial-scale=1.0">\n` +
      `<title>مشروعي</title>\n${styleTag}\n</head>\n<body>\n${scriptTag}\n</body>\n</html>`;
  } else {
    if (fullHtml.includes('</head>')) {
      fullHtml = fullHtml.replace('</head>', () => `${styleTag}\n</head>`);
    } else if (/<head>/i.test(fullHtml)) {
      fullHtml = fullHtml.replace(/<head>/i, () => `<head>\n${styleTag}`);
    } else if (/<html[^>]*>/i.test(fullHtml)) {
      fullHtml = fullHtml.replace(
        /<html([^>]*)>/i,
        (_m: string, attrs: string) => `<html${attrs}>\n<head>\n<meta charset="UTF-8">\n${styleTag}\n</head>`
      );
    } else {
      fullHtml = `<html><head>${styleTag}</head><body>${fullHtml}</body></html>`;
    }

    if (fullHtml.includes('</body>')) {
      fullHtml = fullHtml.replace('</body>', () => `${scriptTag}\n</body>`);
    } else {
      fullHtml += `\n${scriptTag}`;
    }
  }

  return success(c, {
    message: 'تم تجميع الملف بنجاح',
    html: fullHtml,
    size: fullHtml.length,
  });
});

/* ============================================================
   GET /api/export-project?id=X&format=html
   تصدير مشروع واحد كملف HTML
   ============================================================ */

projects.get('/export-project', requireAuth, async (c) => {
  const user = c.get('user')!;
  const projectId = parseInt(c.req.query('id') || '0', 10);
  const format = String(c.req.query('format') || 'html').toLowerCase();

  if (!Number.isFinite(projectId) || projectId <= 0) {
    return fail(c, 'معرف المشروع غير صالح', 400);
  }
  if (format !== 'html') {
    return fail(c, 'الصيغة غير مدعومة حالياً (html فقط)', 400);
  }

  try {
    const project = await c.env.DB.prepare(
      'SELECT id, project_name FROM projects WHERE id = ? AND owner = ? LIMIT 1'
    )
      .bind(projectId, user.username)
      .first<{ id: number; project_name: string }>();

    if (!project) {
      return fail(c, 'المشروع غير موجود أو لا يخصك', 403);
    }

    const filesRows = await c.env.DB.prepare(
      'SELECT file_name, file_content FROM project_files WHERE project_id = ?'
    )
      .bind(project.id)
      .all();

    const files: Record<string, string> = {};
    for (const f of filesRows.results || []) {
      files[(f as any).file_name] = (f as any).file_content;
    }

    const htmlRaw = files['index.html'] || '<!DOCTYPE html><html><body><h1>Empty</h1></body></html>';
    const cssRaw = files['style.css'] || '';
    const jsRaw = files['script.js'] || '';

    let fullHtml = htmlRaw;
    const styleTag = `<style>\n${cssRaw}\n</style>`;
    const scriptTag = `<script>\n${jsRaw}\n</script>`;

    if (fullHtml.includes('</head>')) {
      fullHtml = fullHtml.replace('</head>', `${styleTag}\n</head>`);
    } else if (/<html[^>]*>/i.test(fullHtml)) {
      fullHtml = fullHtml.replace(
        /<html([^>]*)>/i,
        `<html$1><head><meta charset="UTF-8">${styleTag}</head>`
      );
    } else {
      fullHtml = `<!DOCTYPE html>\n<html lang="ar" dir="rtl"><head><meta charset="UTF-8">${styleTag}</head><body>${fullHtml}`;
    }

    if (fullHtml.includes('</body>')) {
      fullHtml = fullHtml.replace('</body>', `${scriptTag}\n</body>`);
    } else {
      fullHtml += `\n${scriptTag}\n</body></html>`;
    }

    try {
      await c.env.DB.prepare(
        'UPDATE project_stats SET last_exported_at = ? WHERE project_id = ?'
      )
        .bind(nowISO(), project.id)
        .run();
      await c.env.DB.prepare(
        'UPDATE project_stats SET export_count = export_count + 1 WHERE project_id = ?'
      )
        .bind(project.id)
        .run();
      await c.env.DB.prepare(
        'UPDATE projects SET last_exported_at = ?, last_export_type = ? WHERE id = ?'
      )
        .bind(nowISO(), 'html', project.id)
        .run();
    } catch {}

    const safeName = safeDownloadName(project.project_name || 'project');

    return new Response(fullHtml, {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeName}.html"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e: any) {
    console.error('export-project:', e);
    return fail(c, 'تعذر تصدير المشروع', 500);
  }
});

/* ============================================================
   🆕 GET /api/export-my-projects?ids=all|1,2,3
   يعيد JSON يحتوي كل المشاريع + ملفاتها (لتحويله إلى ZIP في المتصفح)
   الحد الأقصى: 50 مشروع لكل طلب
   ============================================================ */

projects.get('/export-my-projects', requireAuth, async (c) => {
  const user = c.get('user')!;
  const idsParam = String(c.req.query('ids') || 'all').trim();

  try {
    let projectsRows: any[] = [];

    if (idsParam === 'all') {
      const r = await c.env.DB.prepare(
        `SELECT id, project_name, project_identifier, created_at
         FROM projects
         WHERE owner = ?
         ORDER BY id ASC
         LIMIT 50`
      )
        .bind(user.username)
        .all();
      projectsRows = r.results || [];
    } else {
      const ids = idsParam
        .split(',')
        .map((x) => parseInt(x, 10))
        .filter((x) => Number.isFinite(x) && x > 0)
        .slice(0, 50);

      if (ids.length === 0) {
        return fail(c, 'ids غير صالحة', 400);
      }

      const placeholders = ids.map(() => '?').join(',');
      const r = await c.env.DB.prepare(
        `SELECT id, project_name, project_identifier, created_at
         FROM projects
         WHERE owner = ? AND id IN (${placeholders})
         ORDER BY id ASC`
      )
        .bind(user.username, ...ids)
        .all();
      projectsRows = r.results || [];
    }

    if (projectsRows.length === 0) {
      return success(c, {
        projects: [],
        count: 0,
        message: 'لا توجد مشاريع لتصديرها',
      });
    }

    // جلب كل ملفات كل المشاريع في استعلام واحد
    const projIds = projectsRows.map((p) => p.id);
    const placeholders = projIds.map(() => '?').join(',');
    const filesRows = await c.env.DB.prepare(
      `SELECT project_id, file_name, file_content
       FROM project_files
       WHERE project_id IN (${placeholders})`
    )
      .bind(...projIds)
      .all();

    const filesByProject: Record<number, Record<string, string>> = {};
    for (const f of filesRows.results || []) {
      const pid = (f as any).project_id;
      if (!filesByProject[pid]) filesByProject[pid] = {};
      filesByProject[pid][(f as any).file_name] = (f as any).file_content;
    }

    const result = projectsRows.map((p) => ({
      id: p.id,
      name: p.project_name || 'project',
      identifier: p.project_identifier || 'project',
      folder: sanitizeFolderName(p.project_name || p.project_identifier || 'project'),
      created_at: p.created_at,
      files: filesByProject[p.id] || {},
    }));

    return success(c, {
      projects: result,
      count: result.length,
      exported_at: nowISO(),
      owner: user.username,
    });
  } catch (e: any) {
    console.error('export-my-projects:', e);
    return fail(c, 'تعذر تجميع المشاريع', 500);
  }
});

export default projects;