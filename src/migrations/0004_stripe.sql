-- ============================================================
-- Migration 0004: Stripe integration columns
-- ============================================================

ALTER TABLE payments ADD COLUMN stripe_checkout_session_id TEXT DEFAULT NULL;
ALTER TABLE payments ADD COLUMN stripe_event_id TEXT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_session ON payments(stripe_checkout_session_id);
CREATE INDEX IF NOT EXISTS idx_payments_event ON payments(stripe_event_id);