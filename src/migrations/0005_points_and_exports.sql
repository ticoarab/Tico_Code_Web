-- 0005_points_and_exports.sql
-- نظام النقاط (جواهر + أموال) + سجل التصديرات
-- تاريخ الإنشاء: 2026-11-07

-- ============================================================
-- جدول رصيد النقاط (صف واحد لكل مستخدم)
-- ============================================================
CREATE TABLE IF NOT EXISTS user_points (
  user_id INTEGER PRIMARY KEY,
  gems INTEGER NOT NULL DEFAULT 0,
  gold INTEGER NOT NULL DEFAULT 0,
  last_grant_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- ============================================================
-- سجل تغييرات النقاط (كل عملية إضافة/خصم)
-- ============================================================
CREATE TABLE IF NOT EXISTS points_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,           -- 'gems' | 'gold'
  delta INTEGER NOT NULL,       -- +N (add) | -N (spend)
  reason TEXT NOT NULL,         -- 'weekly_grant' | 'admin_grant' | 'admin_deduct' | 'spend_apk' | 'spend_exe' | 'refund'
  balance_after INTEGER NOT NULL DEFAULT 0,
  admin_user_id INTEGER,        -- معرّف المشرف (لو الإجراء إداري)
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_points_log_user_created
  ON points_log(user_id, created_at DESC);

-- ============================================================
-- سجل التصديرات (HTML | APK | EXE | .ticocode)
-- ============================================================
CREATE TABLE IF NOT EXISTS exports_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  project_id INTEGER,
  project_name TEXT,
  type TEXT NOT NULL,           -- 'html' | 'apk' | 'exe' | 'ticocode'
  file_size INTEGER DEFAULT 0,
  file_name TEXT,
  status TEXT NOT NULL DEFAULT 'success',  -- 'success' | 'failed' | 'pending'
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_exports_log_user_created
  ON exports_log(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exports_log_project
  ON exports_log(project_id);

-- ============================================================
-- Seed: إنشاء صفوف user_points لكل مستخدم موجود
-- ============================================================
INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at)
  SELECT id, 0, 0, NULL, datetime('now') FROM users;