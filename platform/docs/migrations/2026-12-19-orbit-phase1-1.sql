-- ORBIT phase 1, step 1 of 2. Additive: run it BEFORE the new code is live.

-- AlterTable
ALTER TABLE "wallets" ADD COLUMN     "label" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "preferredNetwork" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "priority" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "retiredAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "crypto_tx_claims" (
    "id" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "txid" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crypto_tx_claims_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crypto_tx_claims_orderId_idx" ON "crypto_tx_claims"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "crypto_tx_claims_network_txid_key" ON "crypto_tx_claims"("network", "txid");

-- CreateIndex
CREATE INDEX "audit_logs_accountId_createdAt_idx" ON "audit_logs"("accountId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "wallets_accountId_coin_network_address_key" ON "wallets"("accountId", "coin", "network", "address");

-- AddForeignKey
ALTER TABLE "crypto_tx_claims" ADD CONSTRAINT "crypto_tx_claims_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

