import { readBaselineSql } from '../../../../infrastructure/database/prisma/__tests__/support/baseline-sql.helper';

describe('refund constraints', () => {
  it('enforces positive integer refunds and aggregate captured-balance safety in PostgreSQL', async () => {
    const sql = await readBaselineSql();

    expect(sql).toContain('CREATE TABLE "public"."refunds"');
    expect(sql).toContain('"refunds_amount_positive_check"');
    expect(sql).toContain('FUNCTION public.enforce_refund_balance');
    expect(sql).toContain('CREATE TRIGGER refunds_enforce_balance BEFORE INSERT OR UPDATE');
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain("status IN ('PENDING', 'SUCCEEDED')");
    expect(sql).toContain('refund total exceeds captured transaction amount');
  });
});
