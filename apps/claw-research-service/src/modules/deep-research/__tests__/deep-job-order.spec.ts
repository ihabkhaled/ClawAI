import { freeWaitCutoff, inClaimOrder, isPaidPlanSlug } from '../utilities/deep-job-order.utility';

const at = (minutesAgo: number, now: Date): Date => new Date(now.getTime() - minutesAgo * 60_000);
const now = new Date('2026-12-17T12:00:00Z');
const cutoff = freeWaitCutoff(now, 30);
const job = (id: string, planSlug: string | null, minutesAgo: number) => ({
  id,
  planSlug,
  createdAt: at(minutesAgo, now),
});

describe('the order jobs run in', () => {
  it('treats a named plan other than Free as paid, and no plan fact as Free', () => {
    expect(isPaidPlanSlug('pro')).toBe(true);
    expect(isPaidPlanSlug('free')).toBe(false);
    expect(isPaidPlanSlug(null)).toBe(false);
  });

  it('runs a younger paid job before an older Free job that has not waited long', () => {
    const order = inClaimOrder([job('free-old', 'free', 20), job('paid-new', 'pro', 1)], cutoff);
    expect(order.map((entry) => entry.id)).toEqual(['paid-new', 'free-old']);
  });

  it('lets a Free job that waited longer than the setting take its turn by age', () => {
    const order = inClaimOrder(
      [job('paid-new', 'pro', 5), job('free-starved', 'free', 45), job('free-fresh', 'free', 10)],
      cutoff,
    );
    expect(order.map((entry) => entry.id)).toEqual(['free-starved', 'paid-new', 'free-fresh']);
  });

  it('keeps age order inside each group', () => {
    const order = inClaimOrder(
      [job('p2', 'pro', 2), job('f2', 'free', 4), job('p1', 'plus', 9), job('f1', 'free', 8)],
      cutoff,
    );
    expect(order.map((entry) => entry.id)).toEqual(['p1', 'p2', 'f1', 'f2']);
  });
});
