-- Rollback for 2026-12-17-receipt-uploads.sql (additive: one new table).
-- Redeploy the previous commit first, then run this. Files already in R2
-- stay there; delete the bucket's receipts/ prefix separately if wanted.
DROP TABLE IF EXISTS "payment_confirmation_files";
