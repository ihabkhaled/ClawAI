import { readBaselineSql } from '../../../../infrastructure/database/prisma/__tests__/support/baseline-sql.helper';

const CHECK = 'ADD CONSTRAINT "checkout_sessions_purpose_fields_check"';
const SETUP = "purpose = 'PAYMENT_METHOD_SETUP'";
const PLAN = "purpose = ANY (ARRAY['NEW_SUBSCRIPTION'";
const TOPUP = "purpose = 'CREDIT_TOPUP'";

const readBranch = async (from: string, to?: string): Promise<string> => {
  const sql = await readBaselineSql();
  const check = sql.slice(sql.indexOf(CHECK)).split(';')[0] ?? '';
  const start = check.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  return check.slice(start, to === undefined ? undefined : check.indexOf(to));
};

/**
 * The CHECK constraint is the point.
 *
 * A top-up row satisfies NEITHER the plan branch nor the setup branch, so
 * without its own branch every top-up insert would fail at the database. These
 * assertions also guard the mirror failure: a subscription row that quietly
 * carries credit fields.
 */
describe('credit top-up checkout constraint', () => {
  it('creates the purpose enum with CREDIT_TOPUP, never added in the same transaction', async () => {
    const sql = await readBaselineSql();

    expect(sql).not.toMatch(/ALTER TYPE[\s\S]*ADD VALUE/u);
    expect(sql).toMatch(
      /CREATE TYPE "public"\."CheckoutSessionPurpose" AS ENUM \([^)]*'CREDIT_TOPUP'/u,
    );
  });

  it('has the three credit columns with BIGINT for micro-USD', async () => {
    const sql = await readBaselineSql();

    expect(sql).toContain('"credit_package_id" text');
    expect(sql).toContain('"credit_package_version_id" text');
    // BIGINT, not INTEGER: a large package exceeds INTEGER in micro-USD.
    expect(sql).toContain('"credit_micro_usd" int8');
  });

  it('has exactly one purpose CHECK', async () => {
    const sql = await readBaselineSql();

    expect(sql.match(/ADD CONSTRAINT "checkout_sessions_purpose_fields_check"/gu)).toHaveLength(1);
  });

  it('rejects a CREDIT_TOPUP row missing any credit field', async () => {
    const branch = await readBranch(TOPUP);

    expect(branch).toContain('credit_package_id IS NOT NULL');
    expect(branch).toContain('credit_package_version_id IS NOT NULL');
    expect(branch).toContain('credit_micro_usd IS NOT NULL');
    // Zero credit for real money is a mispriced row, not a purchase.
    expect(branch).toContain('credit_micro_usd > 0');
  });

  it('rejects a CREDIT_TOPUP row carrying plan fields', async () => {
    const branch = await readBranch(TOPUP);

    expect(branch).toContain('plan_id IS NULL');
    expect(branch).toContain('plan_slug IS NULL');
    expect(branch).toContain('plan_price_version_id IS NULL');
    expect(branch).toContain('billing_interval IS NULL');
    expect(branch).toContain('subscription_id IS NULL');
    expect(branch).toContain('proration_quote_id IS NULL');
  });

  it('requires a positive amount on a CREDIT_TOPUP row', async () => {
    const branch = await readBranch(TOPUP);

    expect(branch).toContain('base_amount_minor IS NOT NULL');
    expect(branch).toContain('base_amount_minor > 0');
    expect(branch).toContain('charge_amount_minor IS NOT NULL');
    expect(branch).toContain('charge_amount_minor > 0');
  });

  it('rejects a subscription row that carries credit fields', async () => {
    const branch = await readBranch(PLAN, TOPUP);

    expect(branch).toContain('credit_package_id IS NULL');
    expect(branch).toContain('credit_package_version_id IS NULL');
    expect(branch).toContain('credit_micro_usd IS NULL');
  });

  it('rejects a payment-method-setup row that carries credit fields', async () => {
    const branch = await readBranch(SETUP, PLAN);

    expect(branch).toContain('credit_package_id IS NULL');
    expect(branch).toContain('credit_package_version_id IS NULL');
    expect(branch).toContain('credit_micro_usd IS NULL');
  });

  it('keeps the invariants of the two older branches', async () => {
    const setup = await readBranch(SETUP, PLAN);
    const plan = await readBranch(PLAN, TOPUP);

    expect(setup).toContain('payment_method_consented_at IS NOT NULL');
    expect(plan).toContain('plan_id IS NOT NULL');
  });
});
