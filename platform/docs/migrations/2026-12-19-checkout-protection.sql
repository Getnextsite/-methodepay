-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "buyerUserAgent" TEXT,
ADD COLUMN     "deviceHash" TEXT;

-- AlterTable
ALTER TABLE "payment_links" ADD COLUMN     "maxUses" INTEGER;

-- CreateTable
CREATE TABLE "checkout_codes" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "ip" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checkout_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "checkout_codes_accountId_email_createdAt_idx" ON "checkout_codes"("accountId", "email", "createdAt");

-- CreateIndex
CREATE INDEX "checkout_codes_ip_createdAt_idx" ON "checkout_codes"("ip", "createdAt");

-- CreateIndex
CREATE INDEX "checkout_codes_createdAt_idx" ON "checkout_codes"("createdAt");

-- CreateIndex
CREATE INDEX "orders_accountId_deviceHash_idx" ON "orders"("accountId", "deviceHash");

-- CreateIndex
CREATE INDEX "orders_txid_idx" ON "orders"("txid");

-- AddForeignKey
ALTER TABLE "checkout_codes" ADD CONSTRAINT "checkout_codes_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

