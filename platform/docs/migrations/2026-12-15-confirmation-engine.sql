-- CreateEnum
CREATE TYPE "ConfirmationStatus" AS ENUM ('NOT_REQUIRED', 'AWAITING_SUBMISSION', 'SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED');

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "paymentId" TEXT;

-- CreateTable
CREATE TABLE "confirmation_profiles" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "methodKey" TEXT NOT NULL,
    "currentVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "confirmation_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "confirmation_profile_versions" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "confirmation_profile_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_confirmations" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "profileVersionId" TEXT,
    "definition" JSONB NOT NULL,
    "status" "ConfirmationStatus" NOT NULL DEFAULT 'AWAITING_SUBMISSION',
    "submission" INTEGER NOT NULL DEFAULT 0,
    "channelsOpened" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "lastIdempotencyKey" TEXT,
    "infoRequest" TEXT,
    "decisionNote" TEXT,
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_confirmations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_confirmation_fields" (
    "id" TEXT NOT NULL,
    "confirmationId" TEXT NOT NULL,
    "submission" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_confirmation_fields_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "confirmation_profiles_accountId_methodKey_key" ON "confirmation_profiles"("accountId", "methodKey");

-- CreateIndex
CREATE UNIQUE INDEX "confirmation_profile_versions_profileId_version_key" ON "confirmation_profile_versions"("profileId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "payment_confirmations_orderId_key" ON "payment_confirmations"("orderId");

-- CreateIndex
CREATE INDEX "payment_confirmations_accountId_status_updatedAt_idx" ON "payment_confirmations"("accountId", "status", "updatedAt");

-- CreateIndex
CREATE INDEX "payment_confirmation_fields_confirmationId_submission_idx" ON "payment_confirmation_fields"("confirmationId", "submission");

-- CreateIndex
CREATE UNIQUE INDEX "orders_paymentId_key" ON "orders"("paymentId");

-- AddForeignKey
ALTER TABLE "confirmation_profiles" ADD CONSTRAINT "confirmation_profiles_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "confirmation_profile_versions" ADD CONSTRAINT "confirmation_profile_versions_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "confirmation_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_confirmations" ADD CONSTRAINT "payment_confirmations_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_confirmations" ADD CONSTRAINT "payment_confirmations_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_confirmations" ADD CONSTRAINT "payment_confirmations_profileVersionId_fkey" FOREIGN KEY ("profileVersionId") REFERENCES "confirmation_profile_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_confirmation_fields" ADD CONSTRAINT "payment_confirmation_fields_confirmationId_fkey" FOREIGN KEY ("confirmationId") REFERENCES "payment_confirmations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

