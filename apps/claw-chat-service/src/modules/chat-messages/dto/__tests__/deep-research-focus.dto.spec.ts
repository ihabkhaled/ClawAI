import { createMessageSchema } from '../create-message.dto';

const base = { threadId: 't1', content: 'research solar panels' };

describe('the bought budget on a send (ADR-311)', () => {
  it.each([1_000_000, 20_000_000, 1])(
    "accepts a whole budget of %s (the range is auth-service's to judge)",
    (value) => {
      expect(createMessageSchema.safeParse({ ...base, budgetMicroUsd: value }).success).toBe(true);
    },
  );

  it.each([0, -1, 1.5, '5000000', null, 1e300, Number.NaN])(
    'refuses the budget %j before anything is held',
    (value) => {
      expect(createMessageSchema.safeParse({ ...base, budgetMicroUsd: value }).success).toBe(false);
    },
  );
});

describe('the focus and the smaller report on a send', () => {
  it('accepts a focus up to 300 characters and the smaller-report choice', () => {
    expect(
      createMessageSchema.safeParse({ ...base, focus: 'x'.repeat(300), smallerReport: true })
        .success,
    ).toBe(true);
  });

  it('refuses a longer or empty focus and a non-boolean choice', () => {
    expect(createMessageSchema.safeParse({ ...base, focus: 'x'.repeat(301) }).success).toBe(false);
    expect(createMessageSchema.safeParse({ ...base, focus: '   ' }).success).toBe(false);
    expect(createMessageSchema.safeParse({ ...base, smallerReport: 'yes' }).success).toBe(false);
  });
});
