-- CreateTable
CREATE TABLE "payment_confirmation_files" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "confirmationId" TEXT NOT NULL,
    "submission" INTEGER NOT NULL DEFAULT 0,
    "storageKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_confirmation_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_confirmation_files_confirmationId_submission_idx" ON "payment_confirmation_files"("confirmationId", "submission");

-- CreateIndex
CREATE INDEX "payment_confirmation_files_accountId_sha256_idx" ON "payment_confirmation_files"("accountId", "sha256");

-- AddForeignKey
ALTER TABLE "payment_confirmation_files" ADD CONSTRAINT "payment_confirmation_files_confirmationId_fkey" FOREIGN KEY ("confirmationId") REFERENCES "payment_confirmations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

