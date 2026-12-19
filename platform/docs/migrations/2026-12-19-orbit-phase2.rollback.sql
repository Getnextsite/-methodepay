-- Rollback for 2026-12-19-orbit-phase2.sql. Redeploy the previous commit first
-- and stop the orbit-worker container.
--
-- Orders are not touched: paid orders stay paid. Open quotes, the list of
-- payments to check and the crypto ledger are lost, so back up first.
BEGIN;
DROP TABLE "crypto_transfers";
DROP TABLE "crypto_payment_sessions";
DROP TABLE "crypto_ledger_entries";
DROP TABLE "crypto_scan_states";
COMMIT;
