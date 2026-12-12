-- Account erasure (owner decision, 2026-12): when an account is deleted the invoice ledger is kept
-- for law and accounting, but the person's identifier must go. Issued invoice facts stay immutable
-- (ADR-065) with ONE narrow exception: user_id may be replaced by an erasure placeholder
-- ('erased:' + hex), and only inside a transaction that set claw.account_erasure = 'on'
-- (set_config(..., true), so it ends with the transaction). Every other fact is still checked.
CREATE OR REPLACE FUNCTION "prevent_issued_invoice_mutation"()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'issued invoices cannot be deleted';
  END IF;

  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."number" IS DISTINCT FROM OLD."number"
    OR (
      NEW."user_id" IS DISTINCT FROM OLD."user_id"
      AND NOT (
        COALESCE(current_setting('claw.account_erasure', true), '') = 'on'
        AND NEW."user_id" LIKE 'erased:%'
      )
    )
    OR NEW."subscription_id" IS DISTINCT FROM OLD."subscription_id"
    OR NEW."currency" IS DISTINCT FROM OLD."currency"
    OR NEW."subtotal_minor" IS DISTINCT FROM OLD."subtotal_minor"
    OR NEW."discount_minor" IS DISTINCT FROM OLD."discount_minor"
    OR NEW."tax_minor" IS DISTINCT FROM OLD."tax_minor"
    OR NEW."total_minor" IS DISTINCT FROM OLD."total_minor"
    OR NEW."amount_paid_minor" IS DISTINCT FROM OLD."amount_paid_minor"
    OR NEW."period_start" IS DISTINCT FROM OLD."period_start"
    OR NEW."period_end" IS DISTINCT FROM OLD."period_end"
    OR NEW."issued_at" IS DISTINCT FROM OLD."issued_at"
    OR NEW."paid_at" IS DISTINCT FROM OLD."paid_at"
    OR NEW."created_at" IS DISTINCT FROM OLD."created_at"
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'issued invoice facts are immutable';
  END IF;

  IF NEW."amount_refunded_minor" < OLD."amount_refunded_minor"
    OR NEW."amount_refunded_minor" > OLD."total_minor"
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'invoice refund totals must be monotonic and bounded';
  END IF;

  IF NEW."amount_refunded_minor" = OLD."amount_refunded_minor"
    AND NEW."status" IS DISTINCT FROM OLD."status"
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'invoice status cannot change without a refund';
  END IF;

  IF NEW."amount_refunded_minor" > OLD."amount_refunded_minor"
    AND NEW."status" IS DISTINCT FROM (
      CASE
        WHEN NEW."amount_refunded_minor" = OLD."total_minor" THEN 'REFUNDED'
        ELSE 'PARTIALLY_REFUNDED'
      END
    )
  THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'invoice refund status does not match its refunded total';
  END IF;

  RETURN NEW;
END;
$$;
