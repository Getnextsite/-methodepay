-- Rollback for 2026-12-19-orbit-phase1-1.sql and -2.sql. Run it BEFORE
-- redeploying the previous commit, which needs the old index back.
--
-- NOT lossless. The previous version allows one address per coin and network,
-- so each store keeps only the one its buyers see; the others are first copied
-- to wallets_orbit_backup. Audit logs and transaction claims are dropped.
BEGIN;
CREATE TABLE "wallets_orbit_backup" AS SELECT * FROM "wallets";
DELETE FROM "wallets" w USING (
  SELECT "id", row_number() OVER (
    PARTITION BY "accountId", "coin", "network"
    ORDER BY ("retiredAt" IS NULL) DESC, "active" DESC, "priority", "createdAt"
  ) AS n FROM "wallets"
) r WHERE r."id" = w."id" AND (r.n > 1 OR w."retiredAt" IS NOT NULL);
DROP INDEX IF EXISTS "wallets_accountId_coin_network_address_key";
CREATE UNIQUE INDEX IF NOT EXISTS "wallets_accountId_coin_network_key" ON "wallets"("accountId", "coin", "network");
ALTER TABLE "wallets" DROP COLUMN "label", DROP COLUMN "preferredNetwork", DROP COLUMN "priority", DROP COLUMN "retiredAt";
DROP TABLE "crypto_tx_claims";
DROP TABLE "audit_logs";
COMMIT;
