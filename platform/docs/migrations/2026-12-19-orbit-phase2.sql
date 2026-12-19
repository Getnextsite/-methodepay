-- ORBIT phase 2: payment sessions, transfers, ledger, scan state.
-- Additive: new tables only. Run it before the new code is live.

-- CreateTable
CREATE TABLE "crypto_payment_sessions" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "coin" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "units" DECIMAL(78,0) NOT NULL,
    "decimals" INTEGER NOT NULL,
    "fiatCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" TEXT NOT NULL,
    "rateSources" JSONB NOT NULL DEFAULT '[]',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT NOT NULL DEFAULT '',
    "slot" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "watchUntil" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crypto_payment_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crypto_transfers" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "txid" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "coin" TEXT NOT NULL,
    "units" DECIMAL(78,0) NOT NULL,
    "decimals" INTEGER NOT NULL,
    "blockTime" TIMESTAMP(3) NOT NULL,
    "sessionId" TEXT,
    "dismissed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crypto_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crypto_ledger_entries" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "network" TEXT NOT NULL,
    "coin" TEXT NOT NULL,
    "units" DECIMAL(78,0) NOT NULL,
    "decimals" INTEGER NOT NULL,
    "txid" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "fiatCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "rate" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crypto_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crypto_scan_states" (
    "id" TEXT NOT NULL,
    "busyUntil" TIMESTAMP(3),
    "scannedTo" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastError" TEXT,

    CONSTRAINT "crypto_scan_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crypto_payment_sessions_slot_key" ON "crypto_payment_sessions"("slot");

-- CreateIndex
CREATE INDEX "crypto_payment_sessions_orderId_status_idx" ON "crypto_payment_sessions"("orderId", "status");

-- CreateIndex
CREATE INDEX "crypto_payment_sessions_status_watchUntil_idx" ON "crypto_payment_sessions"("status", "watchUntil");

-- CreateIndex
CREATE INDEX "crypto_payment_sessions_accountId_status_idx" ON "crypto_payment_sessions"("accountId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "crypto_transfers_sessionId_key" ON "crypto_transfers"("sessionId");

-- CreateIndex
CREATE INDEX "crypto_transfers_accountId_sessionId_dismissed_idx" ON "crypto_transfers"("accountId", "sessionId", "dismissed");

-- CreateIndex
CREATE INDEX "crypto_transfers_network_to_sessionId_idx" ON "crypto_transfers"("network", "to", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "crypto_transfers_network_txid_to_coin_units_key" ON "crypto_transfers"("network", "txid", "to", "coin", "units");

-- CreateIndex
CREATE UNIQUE INDEX "crypto_ledger_entries_transferId_key" ON "crypto_ledger_entries"("transferId");

-- CreateIndex
CREATE INDEX "crypto_ledger_entries_accountId_createdAt_idx" ON "crypto_ledger_entries"("accountId", "createdAt");

-- AddForeignKey
ALTER TABLE "crypto_payment_sessions" ADD CONSTRAINT "crypto_payment_sessions_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crypto_payment_sessions" ADD CONSTRAINT "crypto_payment_sessions_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crypto_transfers" ADD CONSTRAINT "crypto_transfers_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crypto_transfers" ADD CONSTRAINT "crypto_transfers_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "crypto_payment_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crypto_ledger_entries" ADD CONSTRAINT "crypto_ledger_entries_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

