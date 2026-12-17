-- ============================================================
-- Migration 0006: Grant 15 starting gold to existing users
-- ============================================================
-- Purpose: Align ALL existing accounts with the new policy
--          "Free plan starts with 15 gold"
--
-- What it does:
--   1. Grants 15 gold to any user who currently has 0 gold and no points activity
--   2. Records the grant in points_log for audit
--
-- Idempotent: safe to run once. Wrangler tracks migration execution.
-- ============================================================

-- Step 1: Grant 15 gold to users who have zero points activity
UPDATE user_points
SET gold = 15, updated_at = datetime('now')
WHERE gold = 0
  AND user_id NOT IN (SELECT DISTINCT user_id FROM points_log);

-- Step 2: Log the grant for audit trail
INSERT INTO points_log (user_id, type, delta, reason, balance_after, created_at)
SELECT user_id, 'gold', 15, 'starting_grant', 15, datetime('now')
FROM user_points
WHERE gold = 15
  AND user_id NOT IN (SELECT DISTINCT user_id FROM points_log);

-- Step 3: Ensure every user has a row in user_points (safety net)
INSERT OR IGNORE INTO user_points (user_id, gems, gold, last_grant_at, updated_at)
SELECT id, 0, 15, NULL, datetime('now') FROM users;