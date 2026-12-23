-- Ad tracking: one new table. Additive; run it before or after the new code.

-- CreateTable
CREATE TABLE "store_tracking" (
    "accountId" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "store_tracking_pkey" PRIMARY KEY ("accountId")
);

-- AddForeignKey
ALTER TABLE "store_tracking" ADD CONSTRAINT "store_tracking_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
