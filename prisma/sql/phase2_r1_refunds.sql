-- Phase 2 R1 — refund awareness columns (platform + project payments).
-- Run on Neon by hand. Idempotent: safe to re-run.

ALTER TABLE "platform_payments" ADD COLUMN IF NOT EXISTS "providerChargeRef" TEXT;
ALTER TABLE "platform_payments" ADD COLUMN IF NOT EXISTS "refundOfPaymentId" TEXT;
CREATE INDEX IF NOT EXISTS "platform_payments_providerChargeRef_idx" ON "platform_payments" ("providerChargeRef");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'platform_payments_refundOfPaymentId_fkey'
  ) THEN
    ALTER TABLE "platform_payments"
      ADD CONSTRAINT "platform_payments_refundOfPaymentId_fkey"
      FOREIGN KEY ("refundOfPaymentId") REFERENCES "platform_payments" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "providerChargeRef" TEXT;
ALTER TABLE "project_payments" ADD COLUMN IF NOT EXISTS "refundOfPaymentId" TEXT;
CREATE INDEX IF NOT EXISTS "project_payments_providerChargeRef_idx" ON "project_payments" ("providerChargeRef");
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'project_payments_refundOfPaymentId_fkey'
  ) THEN
    ALTER TABLE "project_payments"
      ADD CONSTRAINT "project_payments_refundOfPaymentId_fkey"
      FOREIGN KEY ("refundOfPaymentId") REFERENCES "project_payments" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
