-- Rollback for 2026-12-15-confirmation-engine.sql
-- Purely additive migration: rolling back removes only what it added.
-- 1. Redeploy the previous commit first (so no code reads these tables).
-- 2. Then run this. Order data, payments and statuses are untouched;
--    only confirmation submissions and Payment IDs are lost.
-- Backup: Neon point-in-time restore covers the moment before the push.
DROP TABLE IF EXISTS "payment_confirmation_fields";
DROP TABLE IF EXISTS "payment_confirmations";
DROP TABLE IF EXISTS "confirmation_profile_versions";
DROP TABLE IF EXISTS "confirmation_profiles";
DROP INDEX IF EXISTS "orders_paymentId_key";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "paymentId";
DROP TYPE IF EXISTS "ConfirmationStatus";
