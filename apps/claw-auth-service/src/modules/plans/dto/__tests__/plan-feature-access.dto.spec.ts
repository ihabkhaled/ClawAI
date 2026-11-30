import { createPlanSchema } from '../create-plan.dto';
import { updatePlanSchema } from '../update-plan.dto';

const create = { name: 'Xy', slug: 'xy', dailyTokenQuota: 1 };

describe.each([
  ['create', (extra: object) => createPlanSchema.safeParse({ ...create, ...extra })],
  ['update', (extra: object) => updatePlanSchema.safeParse(extra)],
])('%s plan DTO: feature access', (_name, parse) => {
  it('takes any subset of the three features', () => {
    const parsed = parse({ featureAccess: { LIVE_VIDEOS: 'LOCKED', HIGHLIGHTS: 'HIDDEN' } });

    expect(parsed.success).toBe(true);
    expect(parsed.data?.featureAccess).toEqual({ LIVE_VIDEOS: 'LOCKED', HIGHLIGHTS: 'HIDDEN' });
  });

  it.each([
    [{ HIGHLIGHTS: 'OFF' }],
    [{ HIGHLIGHTS: false }],
    [{ HIGHLIGHT: 'ENABLED' }],
    ['ENABLED'],
    [null],
  ])('refuses %j', (featureAccess) => {
    expect(parse({ featureAccess }).success).toBe(false);
  });

  it.each([null, 0, 1, 100_000])('takes a Thread allowance of %s', (value) => {
    expect(parse({ maxThreadGenerationsPerMonth: value }).success).toBe(true);
  });

  it.each([-1, 1.5, 100_001, '3'])('refuses a Thread allowance of %s', (value) => {
    expect(parse({ maxThreadGenerationsPerMonth: value }).success).toBe(false);
    expect(parse({ maxThreadGenerationsLifetime: value }).success).toBe(false);
  });

  it.each([null, 0, 1])('takes a lifetime Thread cap of %s and keeps it', (value) => {
    expect(parse({ maxThreadGenerationsLifetime: value }).data).toMatchObject({
      maxThreadGenerationsLifetime: value,
    });
  });
});
