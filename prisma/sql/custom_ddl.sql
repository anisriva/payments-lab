-- Custom DDL — applied after `prisma db push` (Prisma can't express these).
-- Idempotent: safe to re-run on every build.

-- PlatformSubscription: exactly one of platformPlanPriceId / platformOfferingPriceId
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'platform_subscriptions_one_price_chk'
  ) THEN
    ALTER TABLE "platform_subscriptions"
      ADD CONSTRAINT "platform_subscriptions_one_price_chk"
      CHECK (("platformPlanPriceId" IS NOT NULL)::int + ("platformOfferingPriceId" IS NOT NULL)::int = 1);
  END IF;
END $$;

-- One non-ended base-plan subscription per project
CREATE UNIQUE INDEX IF NOT EXISTS "platform_subscriptions_one_base_plan_per_project"
  ON "platform_subscriptions" ("projectId")
  WHERE "platformPlanPriceId" IS NOT NULL AND "status" NOT IN ('canceled', 'completed');

-- Discounts: a fixed amount needs its currency, a repeating one its length; a price row names one price
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['platform_discounts', 'project_discounts'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_shape_chk') THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I CHECK (("type" <> ''fixed_amount'' OR "currencyCode" IS NOT NULL) AND ("duration" <> ''repeating'' OR "durationCycles" IS NOT NULL))',
        t, t || '_shape_chk');
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'platform_discount_prices_one_price_chk') THEN
    ALTER TABLE "platform_discount_prices" ADD CONSTRAINT "platform_discount_prices_one_price_chk"
      CHECK (("platformPlanPriceId" IS NOT NULL)::int + ("platformOfferingPriceId" IS NOT NULL)::int = 1);
  END IF;
END $$;
