-- ============================================================
-- Migration 0008: Account deletion logging
-- ============================================================

CREATE TABLE IF NOT EXISTS account_deletions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    plan TEXT DEFAULT 'free',
    had_active_subscription INTEGER NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    reason_detail TEXT DEFAULT NULL,
    ip_address TEXT DEFAULT NULL,
    user_agent TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_deletions_created ON account_deletions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_deletions_reason ON account_deletions(reason);