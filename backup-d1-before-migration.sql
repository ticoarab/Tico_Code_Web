PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE d1_migrations(
		id         INTEGER PRIMARY KEY AUTOINCREMENT,
		name       TEXT UNIQUE,
		applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
);
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(1,'0001_initial.sql','2026-11-06 18:36:37');
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(2,'0002_security.sql','2026-11-06 18:36:37');
INSERT INTO "d1_migrations" ("id","name","applied_at") VALUES(3,'0003_subscriptions.sql','2026-11-06 18:36:38');
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    oauth_provider TEXT DEFAULT NULL,
    oauth_id TEXT DEFAULT NULL,
    last_login_at TEXT DEFAULT NULL,
    last_login_ip TEXT DEFAULT NULL,
    last_user_agent TEXT DEFAULT NULL,
    last_activity TEXT DEFAULT NULL,
    last_activity_at TEXT DEFAULT NULL,
    last_ip TEXT DEFAULT NULL,
    last_country TEXT DEFAULT NULL,
    last_device TEXT DEFAULT NULL,
    last_browser TEXT DEFAULT NULL,
    last_os TEXT DEFAULT NULL,
    login_count INTEGER NOT NULL DEFAULT 0,
    email_verified INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "users" ("id","username","email","password_hash","is_admin","oauth_provider","oauth_id","last_login_at","last_login_ip","last_user_agent","last_activity","last_activity_at","last_ip","last_country","last_device","last_browser","last_os","login_count","email_verified","created_at","updated_at") VALUES(1,'test_user','test@example.com','pbkdf2$100000$Xp0bhcSuecXIogv74TjjkA==$9nPEvsnaBtw8TR0jXC2Quk3Eih/4StYh6mTFQQFJl2s=',1,NULL,NULL,'2026-11-06 22:26:21','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','2026-11-06 22:26:21','2026-11-06 22:26:21',NULL,NULL,NULL,NULL,NULL,3,0,'2026-11-06 20:00:45','2026-11-06 20:00:45');
INSERT INTO "users" ("id","username","email","password_hash","is_admin","oauth_provider","oauth_id","last_login_at","last_login_ip","last_user_agent","last_activity","last_activity_at","last_ip","last_country","last_device","last_browser","last_os","login_count","email_verified","created_at","updated_at") VALUES(2,'test_user_v2','test2@example.com','pbkdf2$100000$5YlsGw0ykeDeC30OxTs4yQ==$mLdV8VhsCpC7wTh7z6XDL2tnel6ZqtidOCBkCHhYGCw=',1,NULL,NULL,'2026-11-06 20:06:48','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','2026-11-06 20:07:18','2026-11-06 20:07:18',NULL,NULL,NULL,NULL,NULL,2,0,'2026-11-06 20:06:24','2026-11-06 20:07:30');
INSERT INTO "users" ("id","username","email","password_hash","is_admin","oauth_provider","oauth_id","last_login_at","last_login_ip","last_user_agent","last_activity","last_activity_at","last_ip","last_country","last_device","last_browser","last_os","login_count","email_verified","created_at","updated_at") VALUES(3,'redabouzid357','redabouzi@gmail.com','pbkdf2$100000$KpZs8GxI5hiL2GQJiWjpKw==$ih+7f3xi5bZFFCnD98P0QREUdHv8PAAfUn0ICnFLubU=',0,NULL,NULL,'2026-11-06 21:49:59','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','2026-11-06 21:49:59','2026-11-06 21:49:59',NULL,NULL,NULL,NULL,NULL,1,0,'2026-11-06 21:49:59','2026-11-06 21:49:59');
CREATE TABLE sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    session_token TEXT NOT NULL UNIQUE,
    ip_address TEXT DEFAULT NULL,
    user_agent TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL,
    last_activity TEXT NOT NULL DEFAULT (datetime('now')),
    is_active INTEGER NOT NULL DEFAULT 1,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE remember_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    user_agent TEXT DEFAULT NULL,
    ip_address TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE preferences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    preferences TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "preferences" ("id","username","preferences","created_at","updated_at") VALUES(1,'test_user','{"theme":"system","fontSize":16,"autoSave":true,"saveInterval":60,"saveMode":"unspecified","autoSaveNotify":true,"redirectBehavior":"landing","time":{"seconds":0,"unit":"seconds"}}','2026-11-06 20:00:45','2026-11-06 20:00:45');
INSERT INTO "preferences" ("id","username","preferences","created_at","updated_at") VALUES(2,'test_user_v2','{"theme":"dark","fontSize":18,"autoSave":true,"saveInterval":60,"saveMode":"unspecified","autoSaveNotify":true,"redirectBehavior":"dashboard","time":{"seconds":3600,"unit":"seconds"}}','2026-11-06 20:06:24','2026-11-06 20:07:16');
INSERT INTO "preferences" ("id","username","preferences","created_at","updated_at") VALUES(3,'redabouzid357','{"theme":"system","fontSize":16,"autoSave":true,"saveInterval":60,"saveMode":"unspecified","autoSaveNotify":true,"redirectBehavior":"landing","time":{"seconds":0,"unit":"seconds"}}','2026-11-06 21:49:59','2026-11-06 21:49:59');
CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_name TEXT NOT NULL,
    project_description TEXT DEFAULT NULL,
    project_identifier TEXT NOT NULL UNIQUE,
    owner TEXT NOT NULL,
    last_opened_at TEXT DEFAULT NULL,
    last_saved_at TEXT DEFAULT NULL,
    last_exported_at TEXT DEFAULT NULL,
    last_export_type TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "projects" ("id","project_name","project_description","project_identifier","owner","last_opened_at","last_saved_at","last_exported_at","last_export_type","created_at","updated_at") VALUES(2,'مشروعي الأول','اختبار','mshrway_alawl_65bf17bc','test_user_v2',NULL,'2026-11-06 20:07:08',NULL,NULL,'2026-11-06 20:06:55','2026-11-06 20:06:55');
INSERT INTO "projects" ("id","project_name","project_description","project_identifier","owner","last_opened_at","last_saved_at","last_exported_at","last_export_type","created_at","updated_at") VALUES(3,'00','222','00_ffb95547','redabouzid357',NULL,NULL,NULL,NULL,'2026-11-06 21:59:07','2026-11-06 21:59:07');
CREATE TABLE project_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    file_name TEXT NOT NULL,
    file_content TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    UNIQUE(project_id, file_name)
);
INSERT INTO "project_files" ("id","project_id","file_name","file_content","created_at","updated_at") VALUES(4,2,'index.html',replace('<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>صفحتي</title>\n    <link rel="stylesheet" href="style.css">\n</head>\n<body>\n    <h1>مرحباً بك في تيكو كود</h1>\n    <p>ابدأ بتحرير هذا الملف.</p>\n    <script src="script.js"></script>\n</body>\n</html>','\n',char(10)),'2026-11-06 20:06:55','2026-11-06 20:06:55');
INSERT INTO "project_files" ("id","project_id","file_name","file_content","created_at","updated_at") VALUES(5,2,'style.css','body { background: #ff0000; color: #fff; }','2026-11-06 20:06:55','2026-11-06 20:07:08');
INSERT INTO "project_files" ("id","project_id","file_name","file_content","created_at","updated_at") VALUES(6,2,'script.js',replace('console.log("مرحباً من تيكو كود!");\ndocument.addEventListener("DOMContentLoaded", function() {\n    document.querySelector("h1").style.color = "#00a8cc";\n});','\n',char(10)),'2026-11-06 20:06:55','2026-11-06 20:06:55');
INSERT INTO "project_files" ("id","project_id","file_name","file_content","created_at","updated_at") VALUES(7,3,'index.html',replace('<!DOCTYPE html>\n<html lang="ar" dir="rtl">\n<head>\n    <meta charset="UTF-8">\n    <meta name="viewport" content="width=device-width, initial-scale=1.0">\n    <title>صفحتي</title>\n    <link rel="stylesheet" href="style.css">\n</head>\n<body>\n    <h1>مرحباً بك في تيكو كود</h1>\n    <p>ابدأ بتحرير هذا الملف.</p>\n    <script src="script.js"></script>\n</body>\n</html>','\n',char(10)),'2026-11-06 21:59:08','2026-11-06 21:59:08');
INSERT INTO "project_files" ("id","project_id","file_name","file_content","created_at","updated_at") VALUES(8,3,'style.css',replace('body {\n    font-family: "Tajawal", sans-serif;\n    background: #f5f9fe;\n    color: #0a1a2b;\n    display: flex;\n    justify-content: center;\n    align-items: center;\n    height: 100vh;\n    margin: 0;\n    flex-direction: column;\n    text-align: center;\n}\nh1 { color: #0b3b5c; font-size: 2.5rem; }\np { color: #3a536b; font-size: 1.2rem; }','\n',char(10)),'2026-11-06 21:59:08','2026-11-06 21:59:08');
INSERT INTO "project_files" ("id","project_id","file_name","file_content","created_at","updated_at") VALUES(9,3,'script.js',replace('console.log("مرحباً من تيكو كود!");\ndocument.addEventListener("DOMContentLoaded", function() {\n    document.querySelector("h1").style.color = "#00a8cc";\n});','\n',char(10)),'2026-11-06 21:59:08','2026-11-06 21:59:08');
CREATE TABLE project_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL UNIQUE,
    last_opened_at TEXT DEFAULT NULL,
    last_exported_at TEXT DEFAULT NULL,
    export_count INTEGER NOT NULL DEFAULT 0,
    open_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);
INSERT INTO "project_stats" ("id","project_id","last_opened_at","last_exported_at","export_count","open_count","created_at","updated_at") VALUES(2,2,'2026-11-06 20:07:03',NULL,0,1,'2026-11-06 20:06:55','2026-11-06 20:06:55');
INSERT INTO "project_stats" ("id","project_id","last_opened_at","last_exported_at","export_count","open_count","created_at","updated_at") VALUES(3,3,'2026-11-06 21:59:09',NULL,0,1,'2026-11-06 21:59:08','2026-11-06 21:59:08');
CREATE TABLE user_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    login_count INTEGER NOT NULL DEFAULT 0,
    last_login_at TEXT DEFAULT NULL,
    last_login_ip TEXT DEFAULT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE user_activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    action TEXT NOT NULL,
    details TEXT DEFAULT NULL,
    ip_address TEXT DEFAULT NULL,
    user_agent TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
INSERT INTO "user_activity_log" ("id","user_id","action","details","ip_address","user_agent","created_at") VALUES(1,2,'username_changed','{"from":"fgfgh","to":"test_user_v2"}','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','2026-11-06 20:07:22');
INSERT INTO "user_activity_log" ("id","user_id","action","details","ip_address","user_agent","created_at") VALUES(2,2,'email_changed','{"from":"t00est@example.com","to":"test2@example.com"}','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','2026-11-06 20:07:28');
INSERT INTO "user_activity_log" ("id","user_id","action","details","ip_address","user_agent","created_at") VALUES(3,2,'password_changed','{"sessions_revoked":2}','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','2026-11-06 20:07:30');
CREATE TABLE subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free','pro','business')),
    billing TEXT DEFAULT NULL CHECK (billing IN ('monthly','yearly') OR billing IS NULL),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled','expired','pending')),
    started_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_payment_at TEXT DEFAULT NULL,
    next_payment_at TEXT DEFAULT NULL,
    cancelled_at TEXT DEFAULT NULL,
    stripe_customer_id TEXT DEFAULT NULL,
    stripe_subscription_id TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
INSERT INTO "subscriptions" ("id","user_id","plan","billing","status","started_at","last_payment_at","next_payment_at","cancelled_at","stripe_customer_id","stripe_subscription_id","created_at","updated_at") VALUES(1,1,'free',NULL,'active','2026-11-06 20:00:45',NULL,NULL,NULL,NULL,NULL,'2026-11-06 20:00:45','2026-11-06 20:00:45');
INSERT INTO "subscriptions" ("id","user_id","plan","billing","status","started_at","last_payment_at","next_payment_at","cancelled_at","stripe_customer_id","stripe_subscription_id","created_at","updated_at") VALUES(2,2,'free',NULL,'active','2026-11-06 20:06:24',NULL,NULL,NULL,NULL,NULL,'2026-11-06 20:06:24','2026-11-06 20:06:24');
INSERT INTO "subscriptions" ("id","user_id","plan","billing","status","started_at","last_payment_at","next_payment_at","cancelled_at","stripe_customer_id","stripe_subscription_id","created_at","updated_at") VALUES(3,3,'free',NULL,'active','2026-11-06 21:49:59',NULL,NULL,NULL,NULL,NULL,'2026-11-06 21:49:59','2026-11-06 21:49:59');
CREATE TABLE payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    subscription_id INTEGER DEFAULT NULL,
    amount_cents INTEGER NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'USD',
    billing TEXT DEFAULT NULL,
    plan TEXT DEFAULT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','succeeded','failed','refunded')),
    stripe_payment_intent_id TEXT DEFAULT NULL,
    stripe_invoice_id TEXT DEFAULT NULL,
    paid_at TEXT DEFAULT NULL,
    failure_reason TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE login_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    success INTEGER NOT NULL DEFAULT 0,
    attempted_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE login_blocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    blocked_until INTEGER NOT NULL,
    block_level INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE blacklist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    blacklisted_until INTEGER NOT NULL,
    reason TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE signup_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ip_address TEXT NOT NULL,
    email TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "signup_attempts" ("id","ip_address","email","created_at") VALUES(1,'105.77.211.237','test@example.com','2026-11-06 20:00:45');
INSERT INTO "signup_attempts" ("id","ip_address","email","created_at") VALUES(2,'105.77.211.237','t00est@example.com','2026-11-06 20:06:25');
INSERT INTO "signup_attempts" ("id","ip_address","email","created_at") VALUES(3,'105.77.211.237','redabouzi@gmail.com','2026-11-06 21:49:59');
CREATE TABLE admin_bans (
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
CREATE TABLE admin_notifications (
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
CREATE TABLE contact_messages (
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
INSERT INTO "contact_messages" ("id","source","full_name","email","phone","subject","message","ip_address","user_agent","status","email_sent","resend_id","error_message","created_at") VALUES(1,'platform','ءىرلاىرلاى','redabouzid357@gmail.com','لاءؤ','ؤرىلاىرلا','ىرلاىرلاىرى','105.77.211.237','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36','read',0,NULL,NULL,'2026-11-06 22:37:54');
CREATE TABLE reports (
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
CREATE TABLE admin_actions_log (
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
INSERT INTO "admin_actions_log" ("id","admin_username","action_type","target_type","target_id","target_identifier","details","ip_address","created_at") VALUES(1,'test_user_v2','user_promote','user',1,'test_user','ترقية إلى مشرف','105.77.211.237','2026-11-06 20:19:03');
INSERT INTO "admin_actions_log" ("id","admin_username","action_type","target_type","target_id","target_identifier","details","ip_address","created_at") VALUES(2,'test_user_v2','notification_send','notification',NULL,'86293df4-55b5-4beb-b33f-798983044fc7','إرسال إلى 2 مستخدم','105.77.211.237','2026-11-06 20:19:25');
INSERT INTO "admin_actions_log" ("id","admin_username","action_type","target_type","target_id","target_identifier","details","ip_address","created_at") VALUES(3,'test_user','notification_delete','notification',NULL,'86293df4-55b5-4beb-b33f-798983044fc7','حذف','105.77.211.237','2026-11-06 22:27:48');
CREATE TABLE export_tasks (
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
DELETE FROM sqlite_sequence;
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('d1_migrations',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('users',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('subscriptions',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('preferences',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('signup_attempts',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('projects',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('project_files',9);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('project_stats',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('user_activity_log',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('admin_actions_log',3);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('admin_notifications',2);
INSERT INTO "sqlite_sequence" ("name","seq") VALUES('contact_messages',1);
CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_oauth ON users(oauth_provider, oauth_id);
CREATE INDEX idx_users_is_admin ON users(is_admin);
CREATE INDEX idx_users_last_activity ON users(last_activity_at);
CREATE INDEX idx_sessions_token ON sessions(session_token);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
CREATE INDEX idx_sessions_active ON sessions(is_active);
CREATE INDEX idx_remember_user ON remember_tokens(user_id);
CREATE INDEX idx_remember_hash ON remember_tokens(token_hash);
CREATE INDEX idx_preferences_username ON preferences(username);
CREATE INDEX idx_projects_owner ON projects(owner);
CREATE INDEX idx_projects_identifier ON projects(project_identifier);
CREATE INDEX idx_project_files_project ON project_files(project_id);
CREATE INDEX idx_activity_user ON user_activity_log(user_id);
CREATE INDEX idx_activity_action ON user_activity_log(action);
CREATE INDEX idx_activity_created ON user_activity_log(created_at);
CREATE INDEX idx_subscriptions_user ON subscriptions(user_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);
CREATE INDEX idx_subscriptions_plan ON subscriptions(plan);
CREATE INDEX idx_subscriptions_next_payment ON subscriptions(next_payment_at);
CREATE INDEX idx_payments_user ON payments(user_id);
CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_payments_created ON payments(created_at);
CREATE INDEX idx_login_attempts_ip ON login_attempts(ip_address, attempted_at);
CREATE INDEX idx_blocks_ip_until ON login_blocks(ip_address, blocked_until);
CREATE INDEX idx_blacklist_ip_until ON blacklist(ip_address, blacklisted_until);
CREATE INDEX idx_signup_ip ON signup_attempts(ip_address, created_at);
CREATE INDEX idx_bans_user ON admin_bans(user_id);
CREATE INDEX idx_bans_active ON admin_bans(is_active);
CREATE INDEX idx_notif_recipient ON admin_notifications(recipient_user_id);
CREATE INDEX idx_notif_group ON admin_notifications(message_group_id);
CREATE INDEX idx_notif_unread ON admin_notifications(is_read, is_dismissed);
CREATE INDEX idx_contact_status ON contact_messages(status);
CREATE INDEX idx_contact_created ON contact_messages(created_at);
CREATE INDEX idx_admin_log_admin ON admin_actions_log(admin_username);
CREATE INDEX idx_admin_log_action ON admin_actions_log(action_type);
CREATE INDEX idx_admin_log_created ON admin_actions_log(created_at);
CREATE INDEX idx_export_user ON export_tasks(username);
CREATE INDEX idx_export_status ON export_tasks(status);
CREATE INDEX idx_export_created ON export_tasks(created_at);
