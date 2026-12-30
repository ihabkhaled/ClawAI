-- Puts back the billing values that scripts/rollback/20261230100200_restore_deep_research_wallet_billing.sql set
-- aside. Without that file there is nothing to do. It is its own migration because PostgreSQL cannot use an enum value
-- in the transaction that adds it. A request admitted again since (a new attempt) is kept as it is.
DO $$ BEGIN
  IF to_regclass('"rolled_back_deep_research_admissions"') IS NOT NULL THEN
    UPDATE "deep_research_admissions" AS a
    SET "billing" = 'WALLET'
    FROM "rolled_back_deep_research_admissions" AS s
    WHERE a."id" = s."admission_id" AND a."attempt" = s."attempt" AND a."billing"::text = 'EXEMPT';
    DROP TABLE "rolled_back_deep_research_admissions";
  END IF;
END $$;
