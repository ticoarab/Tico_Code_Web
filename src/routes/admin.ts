/**
 * src/routes/admin.ts
 * لوحة المشرف — كل العمليات الإدارية
 */
import { Hono } from 'hono';
import type { Env } from '../types';
import { success, fail } from '../lib/errors';
import { hashPassword } from '../lib/password';
import { requireAdmin, type AuthUser } from '../middleware/auth';
import { getClientIP, nowISO } from '../lib/helpers';
import { isValidEmail, isValidUsername, getUsernameValidationMessage, PASSWORD_MIN_LENGTH } from '../lib/validators';

type AdminContext = { Bindings: Env; Variables: { user: AuthUser | null } };

const admin = new Hono<AdminContext>();

admin.use('*', requireAdmin);

/* ============================================================
   Helpers
   ============================================================ */

async function logAdminAction(
  env: Env,
  adminUsername: string,
  actionType: string,
  targetType: string | null,
  targetId: number | null,
  targetIdentifier: string | null,
  details: string | null,
  ip: string
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO admin_actions_log
       (admin_username, action_type, target_type, target_id, target_identifier, details, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(adminUsername, actionType, targetType, targetId, targetIdentifier, details, ip, nowISO())
      .run();
  } catch (e) {
    console.error('logAdminAction:', e);
  }
}

function parsePositiveInt(v: any, def = 0): number {
  const n = parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) && n >= 0 ? n : def;
}

function safeStr(v: any, max = 500): string {
  const s = String(v ?? '').trim();
  return s.length > max ? s.substring(0, max) : s;
}

/* ============================================================
   GET /api/admin/check
   ============================================================ */

admin.get('/check', async (c) => {
  const me = c.get('user')!;
  let isAdmin = false;
  try {
    const row = await c.env.DB.prepare('SELECT is_admin FROM users WHERE id = ?')
      .bind(me.user_id)
      .first<{ is_admin: number }>();
    isAdmin = !!row && row.is_admin === 1;
  } catch {}
  return success(c, { is_admin: isAdmin, user_id: me.user_id });
});

/* ============================================================
   GET /api/admin/stats
   ============================================================ */

admin.get('/stats', async (c) => {
  try {
    const q = async (sql: string, ...binds: any[]) => {
      try {
        const r = await c.env.DB.prepare(sql).bind(...binds).first<any>();
        return r;
      } catch {
        return null;
      }
    };

    const totalUsers = (await q('SELECT COUNT(*) as c FROM users'))?.c || 0;
    const onlineUsers = (await q(
      "SELECT COUNT(*) as c FROM users WHERE last_activity_at IS NOT NULL AND last_activity_at > datetime('now', '-5 minutes')"
    ))?.c || 0;
    const newToday = (await q("SELECT COUNT(*) as c FROM users WHERE date(created_at) = date('now')"))?.c || 0;
    const newWeek = (await q("SELECT COUNT(*) as c FROM users WHERE created_at > datetime('now', '-7 days')"))?.c || 0;
    const totalProjects = (await q('SELECT COUNT(*) as c FROM projects'))?.c || 0;
    const totalFiles = (await q('SELECT COUNT(*) as c FROM project_files'))?.c || 0;

    let activeBans = 0;
    try {
      activeBans = (await q('SELECT COUNT(*) as c FROM admin_bans WHERE is_active = 1'))?.c || 0;
    } catch {}

    let blockedIps = 0;
    try {
      blockedIps = (await q('SELECT COUNT(*) as c FROM login_blocks WHERE blocked_until > ?', Math.floor(Date.now() / 1000)))?.c || 0;
    } catch {}

    let unreadMessages = 0;
    try {
      unreadMessages = (await q('SELECT COUNT(*) as c FROM admin_notifications WHERE is_read = 0 AND is_dismissed = 0'))?.c || 0;
    } catch {}

    let recentUsers: any[] = [];
    try {
      const r = await c.env.DB.prepare(
        'SELECT id, username, email, created_at, last_activity_at FROM users ORDER BY id DESC LIMIT 5'
      ).all();
      recentUsers = r.results || [];
    } catch {}

    let activeUsersList: any[] = [];
    try {
      const r = await c.env.DB.prepare(
        "SELECT id, username, last_activity_at FROM users WHERE last_activity_at > datetime('now', '-24 hours') ORDER BY last_activity_at DESC LIMIT 5"
      ).all();
      activeUsersList = r.results || [];
    } catch {}

    const byPlan: Record<string, number> = { free: 0, pro: 0, business: 0 };
    try {
      const r = await c.env.DB.prepare(
        "SELECT plan, COUNT(*) as c FROM subscriptions WHERE status = 'active' GROUP BY plan"
      ).all();
      for (const row of r.results || []) {
        byPlan[(row as any).plan] = (row as any).c;
      }
    } catch {}

    return success(c, {
      stats: {
        total_users: totalUsers,
        online_users: onlineUsers,
        new_today: newToday,
        new_week: newWeek,
        total_projects: totalProjects,
        total_files: totalFiles,
        active_bans: activeBans,
        blocked_ips: blockedIps,
        unread_messages: unreadMessages,
      },
      by_plan: byPlan,
      recent_users: recentUsers,
      active_users: activeUsersList,
      server_time: nowISO(),
    });
  } catch (e: any) {
    console.error('admin stats:', e);
    return fail(c, 'تعذر جلب الإحصائيات', 500);
  }
});

/* ============================================================
   GET /api/admin/users
   Query: search, filter, limit, offset
   ============================================================ */

admin.get('/users', async (c) => {
  const search = safeStr(c.req.query('search'), 100);
  const filter = safeStr(c.req.query('filter'), 20) || 'all';
  const limit = Math.min(200, Math.max(1, parsePositiveInt(c.req.query('limit'), 100)));
  const offset = parsePositiveInt(c.req.query('offset'), 0);

  const where: string[] = [];
  const params: any[] = [];

  if (search !== '') {
    where.push('(u.username LIKE ? OR u.email LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }

  if (filter === 'online') {
    where.push("u.last_activity_at > datetime('now', '-5 minutes')");
  } else if (filter === 'admins') {
    where.push('u.is_admin = 1');
  } else if (filter === 'new') {
    where.push("u.created_at > datetime('now', '-7 days')");
  } else if (filter === 'inactive') {
    where.push("(u.last_activity_at IS NULL OR u.last_activity_at < datetime('now', '-7 days'))");
  } else if (filter === 'banned') {
    where.push("EXISTS (SELECT 1 FROM admin_bans b WHERE b.user_id = u.id AND b.is_active = 1)");
  }

  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  try {
    const countRow = await c.env.DB.prepare(`SELECT COUNT(*) as c FROM users u ${whereSql}`)
      .bind(...params)
      .first<{ c: number }>();
    const total = countRow?.c || 0;

    const rows = await c.env.DB.prepare(
      `SELECT u.id, u.username, u.email, u.is_admin, u.created_at,
              u.last_activity_at, u.last_login_at, u.login_count,
              u.last_ip, u.last_device, u.last_browser, u.last_os
       FROM users u
       ${whereSql}
       ORDER BY u.last_activity_at DESC NULLS LAST, u.id DESC
       LIMIT ${limit} OFFSET ${offset}`
    )
      .bind(...params)
      .all();

    const nowMs = Date.now();
    const users: any[] = [];

    for (const row of (rows.results || []) as any[]) {
      const uid = row.id;
      const uname = row.username;

      const lastActivityMs = row.last_activity_at ? new Date(row.last_activity_at).getTime() : 0;
      const isOnline = lastActivityMs > 0 && (nowMs - lastActivityMs) < 5 * 60 * 1000;

      // Plan
      let plan = 'free';
      try {
        const sub = await c.env.DB.prepare(
          'SELECT plan, status FROM subscriptions WHERE user_id = ? LIMIT 1'
        ).bind(uid).first<{ plan: string; status: string }>();
        if (sub && sub.status === 'active') plan = sub.plan;
      } catch {}

      // Projects
      let projectsCount = 0;
      let projectsSize = 0;
      try {
        const r = await c.env.DB.prepare(
          `SELECT COUNT(*) as c, COALESCE(SUM((SELECT COALESCE(SUM(LENGTH(file_content)),0) FROM project_files WHERE project_id = p.id)),0) as sz
           FROM projects p WHERE p.owner = ?`
        ).bind(uname).first<{ c: number; sz: number }>();
        projectsCount = r?.c || 0;
        projectsSize = r?.sz || 0;
      } catch {}

      // Active ban
      let activeBan: any = null;
      try {
        const ban = await c.env.DB.prepare(
          'SELECT id, reason, banned_until, popup_color FROM admin_bans WHERE user_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1'
        ).bind(uid).first<any>();
        if (ban) {
          activeBan = {
            id: ban.id,
            reason: ban.reason,
            popup_color: ban.popup_color,
            banned_until: ban.banned_until,
            remaining: ban.banned_until ? Math.max(0, ban.banned_until - Math.floor(nowMs / 1000)) : null,
            is_permanent: ban.banned_until === null,
          };
        }
      } catch {}

      let status = 'inactive';
      if (activeBan) status = 'banned';
      else if (isOnline) status = 'active';

      users.push({
        id: uid,
        username: uname,
        email: row.email,
        is_admin: row.is_admin === 1,
        is_online: isOnline,
        status,
        plan,
        created_at: row.created_at,
        last_activity_at: row.last_activity_at,
        last_activity_ago: lastActivityMs > 0 ? Math.floor((nowMs - lastActivityMs) / 1000) : null,
        last_login_at: row.last_login_at,
        last_ip: row.last_ip,
        last_device: row.last_device,
        last_browser: row.last_browser,
        last_os: row.last_os,
        login_count: row.login_count || 0,
        projects_count: projectsCount,
        projects_size: projectsSize,
        active_ban: activeBan,
      });
    }

    return success(c, {
      total,
      returned: users.length,
      users,
      server_time: Math.floor(nowMs / 1000),
    });
  } catch (e: any) {
    console.error('admin users:', e);
    return fail(c, 'تعذر جلب المستخدمين', 500);
  }
});

/* ============================================================
   GET /api/admin/user-details?id=X
   ============================================================ */

admin.get('/user-details', async (c) => {
  const id = parsePositiveInt(c.req.query('id'), 0);
  if (id <= 0) return fail(c, 'id غير صالح', 400);

  try {
    const user = await c.env.DB.prepare(
      `SELECT id, username, email, is_admin, created_at, last_activity_at, last_activity,
              last_login_at, last_login_ip, last_user_agent, last_ip, last_country,
              last_device, last_browser, last_os, login_count
       FROM users WHERE id = ? LIMIT 1`
    ).bind(id).first<any>();

    if (!user) return fail(c, 'المستخدم غير موجود', 404);

    let subscription: any = null;
    try {
      subscription = await c.env.DB.prepare(
        'SELECT * FROM subscriptions WHERE user_id = ? LIMIT 1'
      ).bind(id).first();
    } catch {}

    let projects: any[] = [];
    try {
      const r = await c.env.DB.prepare(
        `SELECT id, project_name, project_identifier, created_at, last_saved_at, last_exported_at,
                (SELECT COUNT(*) FROM project_files WHERE project_id = p.id) as files_count,
                (SELECT COALESCE(SUM(LENGTH(file_content)),0) FROM project_files WHERE project_id = p.id) as total_size
         FROM projects p WHERE owner = ? ORDER BY id DESC LIMIT 100`
      ).bind(user.username).all();
      projects = r.results || [];
    } catch {}

    let bans: any[] = [];
    try {
      const r = await c.env.DB.prepare(
        'SELECT id, reason, message, banned_until, is_active, created_at, lifted_at FROM admin_bans WHERE user_id = ? ORDER BY id DESC LIMIT 20'
      ).bind(id).all();
      bans = r.results || [];
    } catch {}

    let activity: any[] = [];
    try {
      const r = await c.env.DB.prepare(
        'SELECT action, details, ip_address, created_at FROM user_activity_log WHERE user_id = ? ORDER BY id DESC LIMIT 50'
      ).bind(id).all();
      activity = r.results || [];
    } catch {}

    let preferences: any = null;
    try {
      const r = await c.env.DB.prepare(
        'SELECT preferences FROM preferences WHERE username = ? LIMIT 1'
      ).bind(user.username).first<{ preferences: string }>();
      if (r) {
        try {
          preferences = JSON.parse(r.preferences);
        } catch {}
      }
    } catch {}

    return success(c, {
      user,
      subscription,
      projects,
      bans,
      activity,
      preferences,
    });
  } catch (e: any) {
    console.error('admin user-details:', e);
    return fail(c, 'تعذر جلب التفاصيل', 500);
  }
});

/* ============================================================
   POST /api/admin/user-action
   actions: promote|demote|delete|reset_password|revoke_sessions|update_permissions
   ============================================================ */

admin.post('/user-action', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const id = parsePositiveInt(body.id, 0);
  const act = safeStr(body.act, 30);
  if (id <= 0 || !act) return fail(c, 'بيانات ناقصة', 400);

  let target: any;
  try {
    target = await c.env.DB.prepare(
      'SELECT id, username, email, is_admin FROM users WHERE id = ? LIMIT 1'
    ).bind(id).first<any>();
    if (!target) return fail(c, 'المستخدم غير موجود', 404);
  } catch {
    return fail(c, 'خطأ في الخادم', 500);
  }

  if (target.id === me.user_id && act !== 'revoke_sessions') {
    return fail(c, 'لا يمكنك تنفيذ هذا على حسابك', 400);
  }

  const ip = getClientIP(c);

  /* --- promote --- */
  if (act === 'promote') {
    try {
      await c.env.DB.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'user_promote', 'user', id, target.username, 'ترقية إلى مشرف', ip);
      return success(c, { message: 'تم الترقية إلى مشرف' });
    } catch {
      return fail(c, 'فشل الترقية', 500);
    }
  }

  /* --- demote --- */
  if (act === 'demote') {
    try {
      await c.env.DB.prepare('UPDATE users SET is_admin = 0 WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'user_demote', 'user', id, target.username, 'إزالة دور المشرف', ip);
      return success(c, { message: 'تم إزالة صلاحية المشرف' });
    } catch {
      return fail(c, 'فشل الإزالة', 500);
    }
  }

  /* --- reset_password --- */
  if (act === 'reset_password') {
    const pwd = safeStr(body.password, 200);
    if (pwd.length < PASSWORD_MIN_LENGTH) {
      return fail(c, `كلمة المرور ${PASSWORD_MIN_LENGTH} أحرف على الأقل`, 400);
    }
    try {
      const hash = await hashPassword(pwd, c.env.PASSWORD_PEPPER || '');
      await c.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
        .bind(hash, nowISO(), id).run();
      await logAdminAction(c.env, me.username, 'user_reset_password', 'user', id, target.username, 'إعادة تعيين كلمة المرور', ip);
      return success(c, { message: 'تم تعيين كلمة المرور' });
    } catch {
      return fail(c, 'فشل تعيين كلمة المرور', 500);
    }
  }

  /* --- revoke_sessions --- */
  if (act === 'revoke_sessions') {
    let revoked = 0;
    try {
      let cursor: string | undefined = undefined;
      for (let i = 0; i < 10; i++) {
        const list = await c.env.KV.list({ prefix: 'session:', cursor });
        for (const key of list.keys) {
          try {
            const raw = await c.env.KV.get(key.name, 'json');
            if (raw && (raw as any).user_id === id) {
              await c.env.KV.delete(key.name);
              revoked++;
            }
          } catch {}
        }
        if (list.list_complete) break;
        cursor = (list as any).cursor;
        if (!cursor) break;
      }
    } catch {}
    await logAdminAction(c.env, me.username, 'user_revoke_sessions', 'user', id, target.username, `إبطال ${revoked} جلسة`, ip);
    return success(c, { message: `تم إبطال ${revoked} جلسة`, revoked });
  }

  /* --- delete --- */
  if (act === 'delete') {
    const uname = target.username;
    const uemail = target.email;

    try {
      await c.env.DB.prepare(
        'DELETE FROM project_files WHERE project_id IN (SELECT id FROM projects WHERE owner = ?)'
      ).bind(uname).run();
      await c.env.DB.prepare(
        'DELETE FROM project_stats WHERE project_id IN (SELECT id FROM projects WHERE owner = ?)'
      ).bind(uname).run();
      await c.env.DB.prepare('DELETE FROM projects WHERE owner = ?').bind(uname).run();
      await c.env.DB.prepare('DELETE FROM preferences WHERE username = ?').bind(uname).run();
      await c.env.DB.prepare('DELETE FROM subscriptions WHERE user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM payments WHERE user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM user_stats WHERE user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM user_activity_log WHERE user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM remember_tokens WHERE user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM admin_bans WHERE user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM admin_notifications WHERE recipient_user_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM login_attempts WHERE email = ?').bind(uemail).run();
      await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'user_delete', 'user', id, uname, 'حذف نهائي', ip);
    } catch (e: any) {
      console.error('delete user:', e);
      return fail(c, 'فشل الحذف', 500);
    }

    // Revoke sessions
    try {
      let cursor: string | undefined = undefined;
      for (let i = 0; i < 10; i++) {
        const list = await c.env.KV.list({ prefix: 'session:', cursor });
        for (const key of list.keys) {
          try {
            const raw = await c.env.KV.get(key.name, 'json');
            if (raw && (raw as any).user_id === id) {
              await c.env.KV.delete(key.name);
            }
          } catch {}
        }
        if (list.list_complete) break;
        cursor = (list as any).cursor;
        if (!cursor) break;
      }
    } catch {}

    return success(c, { message: 'تم حذف المستخدم نهائياً' });
  }

  return fail(c, 'إجراء غير معروف', 400);
});

/* ============================================================
   POST /api/admin/user-create
   ============================================================ */

admin.post('/user-create', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const username = safeStr(body.username, 30);
  const email = safeStr(body.email, 190).toLowerCase();
  const password = String(body.password || '');
  const isAdmin = !!body.is_admin;

  if (!username || !email || !password) return fail(c, 'جميع الحقول مطلوبة', 400);
  if (!isValidUsername(username)) {
    return fail(c, getUsernameValidationMessage(username), 400);
  }
  if (!isValidEmail(email)) return fail(c, 'البريد غير صحيح', 400);
  if (password.length < PASSWORD_MIN_LENGTH) {
    return fail(c, `كلمة المرور ${PASSWORD_MIN_LENGTH} أحرف على الأقل`, 400);
  }
  if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
    return fail(c, 'يجب أن تحتوي أحرفاً وأرقاماً', 400);
  }

  try {
    const inUsers = await c.env.DB.prepare('SELECT id FROM users WHERE username = ? LIMIT 1').bind(username).first();
    if (inUsers) return fail(c, 'اسم المستخدم مستخدم', 409);

    const inProjects = await c.env.DB.prepare('SELECT id FROM projects WHERE owner = ? LIMIT 1').bind(username).first();
    if (inProjects) return fail(c, 'الاسم مستخدم كمالك مشاريع', 409);

    const inEmails = await c.env.DB.prepare('SELECT id FROM users WHERE email = ? LIMIT 1').bind(email).first();
    if (inEmails) return fail(c, 'البريد مستخدم', 409);
  } catch {
    return fail(c, 'خطأ في التحقق', 500);
  }

  let newId: number;
  try {
    const hash = await hashPassword(password, c.env.PASSWORD_PEPPER || '');
    const result = await c.env.DB.prepare(
      `INSERT INTO users (username, email, password_hash, is_admin, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(username, email, hash, isAdmin ? 1 : 0, nowISO(), nowISO()).run();
    newId = result.meta.last_row_id as number;
  } catch (e: any) {
    console.error('create user:', e);
    return fail(c, 'تعذر إنشاء الحساب', 500);
  }

  const defaultPrefs = JSON.stringify({
    theme: 'system', fontSize: 16, autoSave: true, saveInterval: 60,
    saveMode: 'unspecified', autoSaveNotify: true, redirectBehavior: 'landing',
    time: { seconds: 0, unit: 'seconds' },
  });
  try {
    await c.env.DB.prepare(
      `INSERT INTO preferences (username, preferences, created_at, updated_at) VALUES (?, ?, ?, ?)`
    ).bind(username, defaultPrefs, nowISO(), nowISO()).run();
  } catch {}

  try {
    await c.env.DB.prepare(
      `INSERT INTO subscriptions (user_id, plan, status, started_at) VALUES (?, 'free', 'active', ?)`
    ).bind(newId, nowISO()).run();
  } catch {}

  await logAdminAction(c.env, me.username, 'user_create', 'user', newId, username, 'إنشاء من لوحة المشرف', getClientIP(c));

  return success(c, {
    message: 'تم إنشاء المستخدم',
    user: { id: newId, username, email, is_admin: isAdmin },
  });
});

/* ============================================================
   POST /api/admin/ban
   actions: ban|unban|check|edit
   ============================================================ */

admin.post('/ban', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const action = safeStr(body.action, 20);
  const targetId = parsePositiveInt(body.user_id, 0);
  const ip = getClientIP(c);

  if (action === 'ban') {
    if (targetId <= 0) return fail(c, 'user_id مطلوب', 400);
    const reason = safeStr(body.reason, 500);
    const message = safeStr(body.message, 2000);
    const popupColor = safeStr(body.popup_color, 20) || 'danger';
    const durationHours = parseFloat(String(body.duration_hours ?? '0'));
    const allowLogout = body.allow_logout !== false ? 1 : 0;
    const allowDelete = body.allow_delete_account ? 1 : 0;
    const allowExport = body.allow_export !== false ? 1 : 0;
    const allowContact = body.allow_contact !== false ? 1 : 0;

    if (reason === '') return fail(c, 'السبب مطلوب', 400);
    if (!['danger', 'warning', 'primary', 'purple'].includes(popupColor)) {
      return fail(c, 'لون غير صالح', 400);
    }
    if (targetId === me.user_id) return fail(c, 'لا يمكنك حظر نفسك', 400);

    let target: any;
    try {
      target = await c.env.DB.prepare('SELECT id, username, is_admin FROM users WHERE id = ?').bind(targetId).first<any>();
      if (!target) return fail(c, 'المستخدم غير موجود', 404);
      if (target.is_admin === 1) return fail(c, 'لا يمكن حظر مشرف', 400);
    } catch {
      return fail(c, 'خطأ في التحقق', 500);
    }

    const bannedUntil = durationHours > 0 ? Math.floor(Date.now() / 1000) + Math.floor(durationHours * 3600) : null;

    try {
      await c.env.DB.prepare(
        'UPDATE admin_bans SET is_active = 0, lifted_at = ? WHERE user_id = ? AND is_active = 1'
      ).bind(nowISO(), targetId).run();

      await c.env.DB.prepare(
        `INSERT INTO admin_bans
         (user_id, banned_by, reason, message, popup_color, banned_until, is_active,
          ban_allow_logout, ban_allow_delete_account, ban_allow_export, ban_allow_contact, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
      ).bind(
        targetId, me.user_id, reason, message || null, popupColor, bannedUntil,
        allowLogout, allowDelete, allowExport, allowContact, nowISO()
      ).run();

      await logAdminAction(c.env, me.username, 'user_ban', 'user', targetId, target.username,
        `حظر ${durationHours > 0 ? durationHours + ' ساعة' : 'دائم'}: ${reason}`, ip);
    } catch (e: any) {
      console.error('ban:', e);
      return fail(c, 'تعذر الحظر', 500);
    }

    return success(c, { message: `تم حظر ${target.username}` });
  }

  if (action === 'unban') {
    if (targetId <= 0) return fail(c, 'user_id مطلوب', 400);
    try {
      await c.env.DB.prepare(
        'UPDATE admin_bans SET is_active = 0, lifted_at = ?, lifted_by = ? WHERE user_id = ? AND is_active = 1'
      ).bind(nowISO(), me.user_id, targetId).run();
      await logAdminAction(c.env, me.username, 'user_unban', 'user', targetId, null, 'رفع الحظر', ip);
      return success(c, { message: 'تم رفع الحظر' });
    } catch {
      return fail(c, 'تعذر رفع الحظر', 500);
    }
  }

  if (action === 'edit') {
    const banId = parsePositiveInt(body.ban_id, 0);
    if (banId <= 0) return fail(c, 'ban_id مطلوب', 400);

    const fields: string[] = [];
    const params: any[] = [];
    if ('reason' in body) { fields.push('reason = ?'); params.push(safeStr(body.reason, 500)); }
    if ('message' in body) { fields.push('message = ?'); params.push(safeStr(body.message, 2000) || null); }
    if ('popup_color' in body) {
      const c2 = safeStr(body.popup_color, 20);
      if (['danger', 'warning', 'primary', 'purple'].includes(c2)) {
        fields.push('popup_color = ?'); params.push(c2);
      }
    }
    if ('duration_hours' in body) {
      const h = parseFloat(String(body.duration_hours));
      if (h > 0) { fields.push('banned_until = ?'); params.push(Math.floor(Date.now() / 1000) + Math.floor(h * 3600)); }
      else fields.push('banned_until = NULL');
    }
    for (const [k, col] of Object.entries({
      allow_logout: 'ban_allow_logout',
      allow_delete_account: 'ban_allow_delete_account',
      allow_export: 'ban_allow_export',
      allow_contact: 'ban_allow_contact',
    })) {
      if (k in body) { fields.push(`${col} = ?`); params.push(body[k] ? 1 : 0); }
    }

    if (!fields.length) return fail(c, 'لا يوجد تغييرات', 400);
    params.push(banId);
    try {
      await c.env.DB.prepare(`UPDATE admin_bans SET ${fields.join(', ')} WHERE id = ?`).bind(...params).run();
      await logAdminAction(c.env, me.username, 'ban_edit', 'ban', banId, null, 'تعديل الحظر', ip);
      return success(c, { message: 'تم تحديث الحظر' });
    } catch {
      return fail(c, 'تعذر التحديث', 500);
    }
  }

  return fail(c, 'إجراء غير معروف', 400);
});

/* ============================================================
   GET /api/admin/check-ban?user_id=X
   ============================================================ */

admin.get('/check-ban', async (c) => {
  const userId = parsePositiveInt(c.req.query('user_id'), 0);
  if (userId <= 0) return fail(c, 'user_id مطلوب', 400);

  try {
    const ban = await c.env.DB.prepare(
      `SELECT id, reason, message, popup_color, banned_until, created_at,
              ban_allow_logout, ban_allow_delete_account, ban_allow_export, ban_allow_contact
       FROM admin_bans WHERE user_id = ? AND is_active = 1 ORDER BY id DESC LIMIT 1`
    ).bind(userId).first<any>();

    if (!ban) return success(c, { banned: false });

    const nowSec = Math.floor(Date.now() / 1000);
    const remaining = ban.banned_until ? Math.max(0, ban.banned_until - nowSec) : null;

    if (ban.banned_until && remaining <= 0) {
      await c.env.DB.prepare('UPDATE admin_bans SET is_active = 0, lifted_at = ? WHERE id = ?')
        .bind(nowISO(), ban.id).run();
      return success(c, { banned: false, expired: true });
    }

    return success(c, {
      banned: true,
      ban_id: ban.id,
      reason: ban.reason,
      message: ban.message,
      popup_color: ban.popup_color,
      banned_until: ban.banned_until,
      remaining,
      is_permanent: ban.banned_until === null,
      permissions: {
        can_logout: ban.ban_allow_logout === 1,
        can_delete_account: ban.ban_allow_delete_account === 1,
        can_export: ban.ban_allow_export === 1,
        can_contact: ban.ban_allow_contact === 1,
      },
    });
  } catch {
    return fail(c, 'تعذر التحقق', 500);
  }
});

/* ============================================================
   POST /api/admin/notification-send
   Body: { target: 'all'|'specific'|'username', user_ids?, username?, title, body, icon? }
   ============================================================ */

admin.post('/notification-send', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const target = safeStr(body.target, 20) || 'all';
  const title = safeStr(body.title, 200);
  const bodyText = safeStr(body.body, 5000);
  const icon = safeStr(body.icon, 30) || 'bell';
  const actionLabel = safeStr(body.action_label, 100);
  const actionUrl = safeStr(body.action_url, 500);
  const actionColor = safeStr(body.action_color, 20) || 'primary';

  if (!title || !bodyText) return fail(c, 'العنوان والنص مطلوبان', 400);

  const recipientIds: number[] = [];
  if (target === 'all') {
    try {
      const r = await c.env.DB.prepare('SELECT id FROM users LIMIT 5000').all();
      for (const row of r.results || []) recipientIds.push((row as any).id);
    } catch {}
  } else if (target === 'specific') {
    const ids = Array.isArray(body.user_ids) ? body.user_ids : [];
    for (const id of ids) {
      const n = parseInt(id, 10);
      if (n > 0) recipientIds.push(n);
    }
  } else if (target === 'username') {
    const uname = safeStr(body.username, 100);
    if (uname) {
      try {
        const row = await c.env.DB.prepare('SELECT id FROM users WHERE username = ? LIMIT 1').bind(uname).first<any>();
        if (row) recipientIds.push(row.id);
        else return fail(c, 'المستخدم غير موجود', 404);
      } catch {}
    }
  }

  const unique = Array.from(new Set(recipientIds));
  if (unique.length === 0) return fail(c, 'لا يوجد مستلمون', 400);

  const groupId = crypto.randomUUID();

  let sent = 0;
  try {
    const stmt = c.env.DB.prepare(
      `INSERT INTO admin_notifications
       (message_group_id, recipient_user_id, sender_user_id, title, body, icon,
        action_label, action_url, action_color, delivery_type, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'notification', ?)`
    );
    for (const rid of unique) {
      try {
        await stmt.bind(
          groupId, rid, me.user_id, title, bodyText, icon,
          actionLabel || null, actionUrl || null, actionColor, nowISO()
        ).run();
        sent++;
      } catch (e) {
        console.error('notif send to', rid, e);
      }
    }
  } catch (e: any) {
    console.error('notification-send:', e);
    return fail(c, 'تعذر الإرسال', 500);
  }

  await logAdminAction(c.env, me.username, 'notification_send', 'notification', null, groupId,
    `إرسال إلى ${sent} مستخدم`, getClientIP(c));

  return success(c, { message: `تم إرسال ${sent} إشعار`, sent, group_id: groupId });
});

/* ============================================================
   GET /api/admin/notifications — قائمة الإشعارات المُرسلة
   ============================================================ */

admin.get('/notifications', async (c) => {
  const limit = Math.min(200, Math.max(1, parsePositiveInt(c.req.query('limit'), 50)));
  const offset = parsePositiveInt(c.req.query('offset'), 0);

  try {
    const rows = await c.env.DB.prepare(
      `SELECT message_group_id, MIN(id) as first_id, title, body, icon,
              COUNT(*) as recipient_count,
              SUM(CASE WHEN is_read = 1 THEN 1 ELSE 0 END) as read_count,
              MAX(created_at) as sent_at
       FROM admin_notifications
       WHERE message_group_id IS NOT NULL AND message_group_id != ''
       GROUP BY message_group_id
       ORDER BY MAX(created_at) DESC
       LIMIT ${limit} OFFSET ${offset}`
    ).all();

    const totalRow = await c.env.DB.prepare(
      `SELECT COUNT(DISTINCT message_group_id) as c FROM admin_notifications WHERE message_group_id IS NOT NULL AND message_group_id != ''`
    ).first<{ c: number }>();

    return success(c, {
      total: totalRow?.c || 0,
      returned: (rows.results || []).length,
      notifications: rows.results || [],
    });
  } catch (e: any) {
    console.error('admin notifications:', e);
    return fail(c, 'تعذر جلب الإشعارات', 500);
  }
});

/* ============================================================
   POST /api/admin/notification-delete
   ============================================================ */

admin.post('/notification-delete', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }
  const groupId = safeStr(body.message_group_id, 100);
  if (!groupId) return fail(c, 'message_group_id مطلوب', 400);

  try {
    const r = await c.env.DB.prepare(
      'DELETE FROM admin_notifications WHERE message_group_id = ?'
    ).bind(groupId).run();
    await logAdminAction(c.env, me.username, 'notification_delete', 'notification', null, groupId, 'حذف', getClientIP(c));
    return success(c, { message: `تم حذف ${r.meta.changes} إشعار` });
  } catch {
    return fail(c, 'تعذر الحذف', 500);
  }
});

/* ============================================================
   GET /api/admin/projects
   ============================================================ */

admin.get('/projects', async (c) => {
  const search = safeStr(c.req.query('search'), 100);
  const limit = Math.min(200, Math.max(1, parsePositiveInt(c.req.query('limit'), 100)));
  const offset = parsePositiveInt(c.req.query('offset'), 0);

  const where: string[] = [];
  const params: any[] = [];
  if (search !== '') {
    where.push('(p.project_name LIKE ? OR p.owner LIKE ? OR p.project_identifier LIKE ?)');
    params.push(`%${search}%`, `%${search}%`, `%${search}%`);
  }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';

  try {
    const countRow = await c.env.DB.prepare(`SELECT COUNT(*) as c FROM projects p ${whereSql}`)
      .bind(...params).first<{ c: number }>();

    const rows = await c.env.DB.prepare(
      `SELECT p.id, p.project_name, p.project_identifier, p.owner, p.created_at,
              (SELECT COUNT(*) FROM project_files WHERE project_id = p.id) as files_count,
              (SELECT COALESCE(SUM(LENGTH(file_content)),0) FROM project_files WHERE project_id = p.id) as total_size
       FROM projects p ${whereSql}
       ORDER BY p.id DESC LIMIT ${limit} OFFSET ${offset}`
    ).bind(...params).all();

    return success(c, {
      total: countRow?.c || 0,
      returned: (rows.results || []).length,
      projects: rows.results || [],
    });
  } catch (e: any) {
    console.error('admin projects:', e);
    return fail(c, 'تعذر جلب المشاريع', 500);
  }
});

/* ============================================================
   POST /api/admin/project-action
   actions: delete
   ============================================================ */

admin.post('/project-action', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const id = parsePositiveInt(body.id, 0);
  const act = safeStr(body.act, 30);
  if (id <= 0 || !act) return fail(c, 'بيانات ناقصة', 400);

  const project = await c.env.DB.prepare(
    'SELECT id, project_name, owner FROM projects WHERE id = ? LIMIT 1'
  ).bind(id).first<any>();
  if (!project) return fail(c, 'المشروع غير موجود', 404);

  if (act === 'delete') {
    try {
      await c.env.DB.prepare('DELETE FROM project_files WHERE project_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM project_stats WHERE project_id = ?').bind(id).run();
      await c.env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'project_delete', 'project', id, project.project_name,
        'المالك: ' + project.owner, getClientIP(c));
      return success(c, { message: 'تم حذف المشروع' });
    } catch {
      return fail(c, 'تعذر الحذف', 500);
    }
  }

  return fail(c, 'إجراء غير معروف', 400);
});

/* ============================================================
   GET /api/admin/reports
   ============================================================ */

admin.get('/reports', async (c) => {
  const limit = Math.min(200, Math.max(1, parsePositiveInt(c.req.query('limit'), 100)));
  const offset = parsePositiveInt(c.req.query('offset'), 0);

  try {
    const rows = await c.env.DB.prepare(
      `SELECT id, source, full_name, email, phone, subject, message, status,
              ip_address, created_at
       FROM contact_messages
       ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`
    ).all();

    const totalRow = await c.env.DB.prepare('SELECT COUNT(*) as c FROM contact_messages').first<{ c: number }>();

    return success(c, {
      total: totalRow?.c || 0,
      returned: (rows.results || []).length,
      reports: rows.results || [],
    });
  } catch (e: any) {
    console.error('admin reports:', e);
    return fail(c, 'تعذر جلب التقارير', 500);
  }
});

/* ============================================================
   POST /api/admin/report-action
   actions: delete | mark_read
   ============================================================ */

admin.post('/report-action', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }
  const id = parsePositiveInt(body.id, 0);
  const act = safeStr(body.act, 30);
  if (id <= 0 || !act) return fail(c, 'بيانات ناقصة', 400);

  if (act === 'delete') {
    try {
      await c.env.DB.prepare('DELETE FROM contact_messages WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'report_delete', 'report', id, null, 'حذف', getClientIP(c));
      return success(c, { message: 'تم الحذف' });
    } catch {
      return fail(c, 'تعذر الحذف', 500);
    }
  }
  if (act === 'mark_read') {
    try {
      await c.env.DB.prepare("UPDATE contact_messages SET status = 'read' WHERE id = ?").bind(id).run();
      return success(c, { message: 'تم التعيين كمقروء' });
    } catch {
      return fail(c, 'تعذر التحديث', 500);
    }
  }
  return fail(c, 'إجراء غير معروف', 400);
});

/* ============================================================
   GET /api/admin/security
   ============================================================ */

admin.get('/security', async (c) => {
  const nowSec = Math.floor(Date.now() / 1000);

  let blocks: any[] = [];
  try {
    const r = await c.env.DB.prepare(
      `SELECT id, ip_address, email, blocked_until, block_level, created_at
       FROM login_blocks WHERE blocked_until > ? ORDER BY id DESC LIMIT 100`
    ).bind(nowSec).all();
    blocks = (r.results || []).map((b: any) => ({
      ...b,
      remaining: Math.max(0, b.blocked_until - nowSec),
    }));
  } catch {}

  let blacklist: any[] = [];
  try {
    const r = await c.env.DB.prepare(
      `SELECT id, ip_address, email, reason, blacklisted_until, created_at
       FROM blacklist WHERE blacklisted_until > ? ORDER BY id DESC LIMIT 100`
    ).bind(nowSec).all();
    blacklist = (r.results || []).map((b: any) => ({
      ...b,
      remaining: Math.max(0, b.blacklisted_until - nowSec),
    }));
  } catch {}

  let failures: any[] = [];
  try {
    const r = await c.env.DB.prepare(
      `SELECT ip_address, email, attempted_at FROM login_attempts WHERE success = 0 ORDER BY id DESC LIMIT 100`
    ).all();
    failures = r.results || [];
  } catch {}

  let adminBans: any[] = [];
  try {
    const r = await c.env.DB.prepare(
      `SELECT b.id, b.user_id, b.reason, b.message, b.popup_color, b.banned_until,
              b.is_active, b.created_at, b.lifted_at,
              u.username, u.email
       FROM admin_bans b LEFT JOIN users u ON u.id = b.user_id
       ORDER BY b.id DESC LIMIT 200`
    ).all();
    adminBans = (r.results || []).map((b: any) => ({
      ...b,
      remaining: b.banned_until ? Math.max(0, b.banned_until - nowSec) : null,
    }));
  } catch {}

  return success(c, {
    server_time: nowSec,
    blocks,
    blacklist,
    failures,
    admin_bans: adminBans,
  });
});

/* ============================================================
   POST /api/admin/security-action
   ============================================================ */

admin.post('/security-action', async (c) => {
  const me = c.get('user')!;
  let body: any;
  try {
    body = await c.req.json();
  } catch {
    return fail(c, 'بيانات غير صالحة', 400);
  }

  const type = safeStr(body.type, 20);
  const act = safeStr(body.act, 20);
  const id = parsePositiveInt(body.id, 0);

  try {
    if (type === 'block' && act === 'remove') {
      if (id <= 0) return fail(c, 'id مطلوب', 400);
      await c.env.DB.prepare('DELETE FROM login_blocks WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'security_block_remove', 'ip', id, null, 'رفع حظر تصاعدي', getClientIP(c));
      return success(c, { message: 'تم رفع الحظر التصاعدي' });
    }
    if (type === 'blacklist' && act === 'remove') {
      if (id <= 0) return fail(c, 'id مطلوب', 400);
      await c.env.DB.prepare('DELETE FROM blacklist WHERE id = ?').bind(id).run();
      await logAdminAction(c.env, me.username, 'security_blacklist_remove', 'ip', id, null, 'إزالة من القائمة السوداء', getClientIP(c));
      return success(c, { message: 'تم إزالة IP من القائمة السوداء' });
    }
    if (type === 'failure' && act === 'remove_ip') {
      const ip = safeStr(body.ip, 45);
      if (!ip) return fail(c, 'ip مطلوب', 400);
      await c.env.DB.prepare('DELETE FROM login_attempts WHERE ip_address = ? AND success = 0').bind(ip).run();
      await logAdminAction(c.env, me.username, 'security_failures_clear', 'ip', null, ip, 'مسح المحاولات الفاشلة', getClientIP(c));
      return success(c, { message: 'تم مسح سجل المحاولات' });
    }
  } catch (e) {
    return fail(c, 'تعذر التنفيذ', 500);
  }
  return fail(c, 'إجراء غير معروف', 400);
});

/* ============================================================
   GET /api/admin/actions-log
   ============================================================ */

admin.get('/actions-log', async (c) => {
  const limit = Math.min(200, Math.max(1, parsePositiveInt(c.req.query('limit'), 100)));
  const offset = parsePositiveInt(c.req.query('offset'), 0);

  try {
    const rows = await c.env.DB.prepare(
      `SELECT id, admin_username, action_type, target_type, target_id, target_identifier,
              details, ip_address, created_at
       FROM admin_actions_log ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`
    ).all();
    const totalRow = await c.env.DB.prepare('SELECT COUNT(*) as c FROM admin_actions_log').first<{ c: number }>();
    return success(c, {
      total: totalRow?.c || 0,
      returned: (rows.results || []).length,
      logs: rows.results || [],
    });
  } catch {
    return fail(c, 'تعذر جلب السجل', 500);
  }
});

export default admin;