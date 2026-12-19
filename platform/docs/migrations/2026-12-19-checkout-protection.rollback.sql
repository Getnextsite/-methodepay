-- Rollback for 2026-12-19-checkout-protection.sql (additive: one table, three
-- columns, two indexes). Redeploy the previous commit first, then run this.
-- It loses the device hashes and browsers recorded on orders, and the payment
-- limits set on links. Rules saved in notification_settings.fraud and dispute
-- entries on orders stay; the previous code ignores them.
DROP TABLE IF EXISTS "checkout_codes";
DROP INDEX IF EXISTS "orders_accountId_deviceHash_idx";
DROP INDEX IF EXISTS "orders_txid_idx";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "buyerUserAgent", DROP COLUMN IF EXISTS "deviceHash";
ALTER TABLE "payment_links" DROP COLUMN IF EXISTS "maxUses";
