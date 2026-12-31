import { readBaselineSql } from '../../../../infrastructure/database/prisma/__tests__/support/baseline-sql.helper';

const readCheck = async (): Promise<string> => {
  const sql = await readBaselineSql();
  const start = sql.indexOf('ADD CONSTRAINT "checkout_sessions_purpose_fields_check"');
  expect(start).toBeGreaterThan(-1);
  return sql.slice(start).split(';')[0] ?? '';
};

describe('payment-method setup constraint', () => {
  it('enforces purpose-dependent fields in PostgreSQL', async () => {
    const check = await readCheck();

    expect(check).toMatch(/purpose = 'PAYMENT_METHOD_SETUP'[\s\S]*plan_id IS NULL/u);
    expect(check).toMatch(/purpose = ANY \(ARRAY\['NEW_SUBSCRIPTION'[\s\S]*plan_id IS NOT NULL/u);
    expect(check).toContain('payment_method_consented_at IS NOT NULL');
  });

  it('permits the refundable provider verification amount', async () => {
    const check = await readCheck();
    const setup = check.slice(0, check.indexOf('purpose = ANY'));

    expect(setup).toContain("purpose = 'PAYMENT_METHOD_SETUP'");
    expect(setup).toContain('base_amount_minor IS NOT NULL');
    expect(setup).toContain('charge_amount_minor IS NOT NULL');
    expect(setup).toContain('payment_method_consented_at IS NOT NULL');
  });
});
