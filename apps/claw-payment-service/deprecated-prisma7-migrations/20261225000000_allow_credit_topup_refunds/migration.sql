-- Credit top-ups arrived in 20260829120200 without this function learning about them, so every
-- top-up refund was rejected. Same function, same balance protection, one more charge type.
-- No data is touched: refund events that failed before are not replayed.
CREATE OR REPLACE FUNCTION "enforce_refund_balance"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  captured_amount INTEGER;
  captured_currency TEXT;
  captured_provider_amount INTEGER;
  captured_provider_currency TEXT;
  reserved_amount BIGINT;
  reserved_provider_amount BIGINT;
BEGIN
  IF NEW.status NOT IN ('PENDING', 'SUCCEEDED') THEN
    RETURN NEW;
  END IF;

  SELECT
      "amount_minor",
      "currency",
      COALESCE("provider_amount_minor", "amount_minor"),
      COALESCE("provider_currency", "currency")
    INTO
      captured_amount,
      captured_currency,
      captured_provider_amount,
      captured_provider_currency
    FROM "payment_transactions"
   WHERE "id" = NEW."payment_transaction_id"
     AND "type" IN ('CHARGE', 'RENEWAL', 'PRORATION_CHARGE', 'CREDIT_TOPUP')
     AND "status" = 'CAPTURED'
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'refund target is not a captured charge';
  END IF;

  IF NEW."currency" <> captured_currency
     OR NEW."provider_currency" <> captured_provider_currency THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'refund currency does not match captured transaction';
  END IF;

  SELECT
      COALESCE(SUM("amount_minor"), 0),
      COALESCE(SUM("provider_amount_minor"), 0)
    INTO reserved_amount, reserved_provider_amount
    FROM "refunds"
   WHERE "payment_transaction_id" = NEW."payment_transaction_id"
     AND status IN ('PENDING', 'SUCCEEDED')
     AND "id" <> NEW."id";

  IF reserved_amount + NEW."amount_minor" > captured_amount
     OR reserved_provider_amount + NEW."provider_amount_minor" > captured_provider_amount THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'refund total exceeds captured transaction amount';
  END IF;

  RETURN NEW;
END;
$$;
