-- ============================================================
-- Migration 0003: Security & admin tables
-- ============================================================

CREATE TABLE IF NOT EXISTS login_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    success INTEGER NOT NULL DEFAULT 0,
    attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_login_attempts_ip ON login_attempts(ip_address, attempted_at);

CREATE TABLE IF NOT EXISTS login_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    blocked_until INTEGER NOT NULL,
    block_level INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_blocks_ip_until ON login_blocks(ip_address, blocked_until);

CREATE TABLE IF NOT EXISTS blacklist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    blacklisted_until INTEGER NOT NULL,
    reason TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_blacklist_ip_until ON blacklist(ip_address, blacklisted_until);

CREATE TABLE IF NOT EXISTS signup_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_signup_ip ON signup_attempts(ip_address, created_at);

CREATE TABLE IF NOT EXISTS admin_bans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    banned_by INTEGER NOT NULL,
    reason TEXT NOT NULL,
    message TEXT DEFAULT NULL,
    popup_color TEXT DEFAULT 'danger',
    banned_until INTEGER DEFAULT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    ban_allow_logout INTEGER NOT NULL DEFAULT 1,
    ban_allow_delete_account INTEGER NOT NULL DEFAULT 0,
    ban_allow_export INTEGER NOT NULL DEFAULT 1,
    ban_allow_contact INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    lifted_at TEXT DEFAULT NULL,
    lifted_by INTEGER DEFAULT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_bans_user ON admin_bans(user_id);
CREATE INDEX IF NOT EXISTS idx_bans_active ON admin_bans(is_active);

CREATE TABLE IF NOT EXISTS admin_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_group_id TEXT DEFAULT NULL,
    recipient_user_id INTEGER NOT NULL,
    sender_user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    icon TEXT DEFAULT 'bell',
    action_label TEXT DEFAULT NULL,
    action_url TEXT DEFAULT NULL,
    action_color TEXT DEFAULT 'primary',
    delivery_type TEXT NOT NULL DEFAULT 'notification' CHECK (delivery_type IN ('notification','popup')),
    popup_style TEXT DEFAULT NULL,
    scheduled_at TEXT DEFAULT NULL,
    is_delivered INTEGER NOT NULL DEFAULT 0,
    delivered_at TEXT DEFAULT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    read_at TEXT DEFAULT NULL,
    is_dismissed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_notif_recipient ON admin_notifications(recipient_user_id);
CREATE INDEX IF NOT EXISTS idx_notif_group ON admin_notifications(message_group_id);
CREATE INDEX IF NOT EXISTS idx_notif_unread ON admin_notifications(is_read, is_dismissed);

CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source TEXT NOT NULL DEFAULT 'platform',
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT DEFAULT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    user_agent TEXT DEFAULT NULL,
    status TEXT DEFAULT 'new',
    email_sent INTEGER NOT NULL DEFAULT 0,
    resend_id TEXT DEFAULT NULL,
    error_message TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_contact_status ON contact_messages(status);
CREATE INDEX IF NOT EXISTS idx_contact_created ON contact_messages(created_at);

CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_username TEXT DEFAULT NULL,
    reporter_email TEXT DEFAULT NULL,
    reported_type TEXT NOT NULL,
    reported_id INTEGER DEFAULT NULL,
    reported_owner TEXT DEFAULT NULL,
    reason TEXT NOT NULL,
    details TEXT DEFAULT NULL,
    status TEXT DEFAULT 'pending',
    ip_address TEXT DEFAULT NULL,
    admin_note TEXT DEFAULT NULL,
    resolved_by TEXT DEFAULT NULL,
    resolved_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_actions_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    admin_username TEXT NOT NULL,
    action_type TEXT NOT NULL,
    target_type TEXT DEFAULT NULL,
    target_id INTEGER DEFAULT NULL,
    target_identifier TEXT DEFAULT NULL,
    details TEXT DEFAULT NULL,
    ip_address TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admin_log_admin ON admin_actions_log(admin_username);
CREATE INDEX IF NOT EXISTS idx_admin_log_action ON admin_actions_log(action_type);
CREATE INDEX IF NOT EXISTS idx_admin_log_created ON admin_actions_log(created_at);

CREATE TABLE IF NOT EXISTS export_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    project_identifier TEXT DEFAULT NULL,
    project_name TEXT DEFAULT NULL,
    export_type TEXT NOT NULL,
    files_count INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    file_name TEXT DEFAULT NULL,
    file_size INTEGER DEFAULT NULL,
    download_url TEXT DEFAULT NULL,
    error_message TEXT DEFAULT NULL,
    ip_address TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    completed_at TEXT DEFAULT NULL
);

CREATE INDEX IF NOT EXISTS idx_export_user ON export_tasks(username);
CREATE INDEX IF NOT EXISTS idx_export_status ON export_tasks(status);
CREATE INDEX IF NOT EXISTS idx_export_created ON export_tasks(created_at);