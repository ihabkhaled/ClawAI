import { DEFAULT_DEEP_ADMISSION_LIMITS } from '../utilities/deep-admission-limits.utility';
import {
  freeWaitCutoff,
  inClaimOrder,
  isPaidPlanSlug,
  paidOrWaitedWhere,
} from '../utilities/deep-job-order.utility';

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

describe('the edges of the order, as they are today', () => {
  it('lets a Free job count as paid after 30 minutes by default', () => {
    expect(DEFAULT_DEEP_ADMISSION_LIMITS.freeJobPriorityAfterMinutes).toBe(30);
  });

  it('counts a Free job as paid from exactly the wait limit, not one millisecond before', () => {
    const freeAt = (id: string, createdAt: Date) => ({ id, planSlug: 'free', createdAt });
    const order = inClaimOrder(
      [
        job('paid', 'pro', 1),
        freeAt('just-under', new Date(cutoff.getTime() + 1)),
        freeAt('exact', cutoff),
      ],
      cutoff,
    );
    expect(order.map((entry) => entry.id)).toEqual(['exact', 'paid', 'just-under']);
  });

  it('asks the database for the same group', () => {
    expect(paidOrWaitedWhere(cutoff)).toEqual({
      OR: [{ planSlug: { not: 'free' } }, { createdAt: { lte: cutoff } }],
    });
  });
});
