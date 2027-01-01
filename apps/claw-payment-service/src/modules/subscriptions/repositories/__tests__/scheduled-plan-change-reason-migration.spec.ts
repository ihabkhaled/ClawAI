import { readBaselineSql } from '../../../../infrastructure/database/prisma/__tests__/support/baseline-sql.helper';

describe('scheduled plan change reason constraint', () => {
  it('adds a constrained reason that distinguishes retirement from user downgrade', async () => {
    const sql = await readBaselineSql();

    expect(sql).toContain('"scheduled_change_reason" text');
    expect(sql).toMatch(
      /"subscriptions_scheduled_change_reason_check"[^;]*'USER_REQUESTED_DOWNGRADE'[^;]*'PLAN_RETIREMENT'/u,
    );
  });
});
