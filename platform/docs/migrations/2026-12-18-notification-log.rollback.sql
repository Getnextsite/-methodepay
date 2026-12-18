-- Rollback for 2026-12-18-notification-log.sql (additive: one table, one column).
-- Redeploy the previous commit first, then run this. If Telegram approvals were
-- turned on for any store, its bot still points at /api/telegram/<account>;
-- taps will get a 404 until the merchant removes the webhook (any bot API
-- deleteWebhook call) or turns approvals on again after a redeploy.
DROP TABLE IF EXISTS "notification_deliveries";
ALTER TABLE "notification_settings" DROP COLUMN IF EXISTS "telegramApprovals";
