-- Phase 2 D1 — discount tables + discount columns on orders/subscriptions.
-- Run on Neon by hand. Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS "platform_discounts" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,                       -- percentage | fixed_amount
  "value" INTEGER NOT NULL,
  "currencyCode" CHAR(3),
  "duration" TEXT NOT NULL,                   -- once | repeating | forever
  "durationCycles" INTEGER,
  "maxRedemptions" INTEGER,
  "maxRedemptionsPerCustomer" INTEGER,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "providerDiscountRefs" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);

CREATE TABLE IF NOT EXISTS "platform_discount_prices" (
  "id" TEXT PRIMARY KEY,
  "discountId" TEXT NOT NULL REFERENCES "platform_discounts" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "platformPlanPriceId" TEXT,
  "platformOfferingPriceId" TEXT
);

CREATE TABLE IF NOT EXISTS "project_discounts" (
  "id" TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "projects" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "value" INTEGER NOT NULL,
  "currencyCode" CHAR(3),
  "duration" TEXT NOT NULL,
  "durationCycles" INTEGER,
  "maxRedemptions" INTEGER,
  "maxRedemptionsPerCustomer" INTEGER,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "providerDiscountRefs" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  UNIQUE ("projectId", "code")
);

CREATE TABLE IF NOT EXISTS "project_discount_prices" (
  "id" TEXT PRIMARY KEY,
  "discountId" TEXT NOT NULL REFERENCES "project_discounts" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "projectOfferingPriceId" TEXT NOT NULL
);

ALTER TABLE "platform_orders"         ADD COLUMN IF NOT EXISTS "discountId" TEXT, ADD COLUMN IF NOT EXISTS "discountAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "platform_subscriptions"  ADD COLUMN IF NOT EXISTS "discountId" TEXT, ADD COLUMN IF NOT EXISTS "discountAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "project_orders"          ADD COLUMN IF NOT EXISTS "discountId" TEXT, ADD COLUMN IF NOT EXISTS "discountAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "project_subscriptions"   ADD COLUMN IF NOT EXISTS "discountId" TEXT, ADD COLUMN IF NOT EXISTS "discountAmount" INTEGER NOT NULL DEFAULT 0;

-- Check constraints (spec D1): fixed_amount ⇒ currencyCode; repeating ⇒ durationCycles;
-- platform discount prices name exactly one price kind.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_discounts_shape_chk') THEN
    ALTER TABLE "platform_discounts" ADD CONSTRAINT "platform_discounts_shape_chk"
      CHECK (("type" <> 'fixed_amount' OR "currencyCode" IS NOT NULL)
         AND ("duration" <> 'repeating' OR "durationCycles" IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'project_discounts_shape_chk') THEN
    ALTER TABLE "project_discounts" ADD CONSTRAINT "project_discounts_shape_chk"
      CHECK (("type" <> 'fixed_amount' OR "currencyCode" IS NOT NULL)
         AND ("duration" <> 'repeating' OR "durationCycles" IS NOT NULL));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_discount_prices_one_price_chk') THEN
    ALTER TABLE "platform_discount_prices" ADD CONSTRAINT "platform_discount_prices_one_price_chk"
      CHECK (("platformPlanPriceId" IS NOT NULL)::int + ("platformOfferingPriceId" IS NOT NULL)::int = 1);
  END IF;
END $$;
