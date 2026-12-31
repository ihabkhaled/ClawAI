// ADR-140 production incident (2026-10-01): the plan table allowed any trial
// length, but plan_trial_redemptions still demanded exactly 30 days, so a 90-day
// Free plan made every signup and every admin Free assignment fail with HTTP 500.
// This reads the migrations and asserts that the CURRENT definition of
// every trial constraint (the last statement that sets it) fixes no day count.
//
import { MIGRATION_STATEMENTS } from './support/baseline-sql.helper';

const TRIAL_CONSTRAINTS = ['plans_trial_duration_check', 'plan_trial_redemptions_duration_check'];

function lastDefinition(constraint: string): string {
  const defines = MIGRATION_STATEMENTS.filter(
    (sql) => sql.includes(constraint) && /\bCHECK\b/u.test(sql),
  );
  return defines.at(-1) ?? '';
}

describe('trial length is never hard-coded in the database', () => {
  it.each(TRIAL_CONSTRAINTS)('%s has a current CHECK definition', (constraint) => {
    expect(lastDefinition(constraint)).not.toBe('');
  });

  it.each(TRIAL_CONSTRAINTS)('%s does not pin a fixed number of days', (constraint) => {
    const definition = lastDefinition(constraint);
    expect(definition).not.toMatch(/INTERVAL\s+'\d+\s+days?'/iu);
    expect(definition).not.toMatch(/trial_duration_days"?\s*=\s*\d+/iu);
  });

  // `>=` since the anti-abuse migration (2026-11-27): a trial refused by the
  // one-trial-per-device rule is stored already over (expires_at = started_at).
  it('a redemption only has to end at or after it starts, so admins can extend it', () => {
    expect(lastDefinition('plan_trial_redemptions_duration_check')).toMatch(
      /expires_at\s*>=\s*started_at/u,
    );
  });
});
