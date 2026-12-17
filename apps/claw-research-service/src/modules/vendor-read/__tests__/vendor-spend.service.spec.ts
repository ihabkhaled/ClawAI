import { VendorPlatform } from '../enums/platform-read-kind.enum';
import { VendorSpendService } from '../services/vendor-spend.service';
import { type VendorReservation, VendorSkipReason } from '../types/vendor-read.types';
import { FakeRedis, settingsServiceOf, switchesOn } from './support/vendor-read.support';

const CAPS = {
  'research.vendorJobCapMicroUsd': '300000',
  'research.vendorDayCapMicroUsd': '1000000',
  'research.vendorFacebookJobCapMicroUsd': '100000',
  'research.vendorFacebookDayCapMicroUsd': '150000',
};

async function serviceOf(
  caps: Record<string, string> = CAPS,
): Promise<{ spend: VendorSpendService; redis: FakeRedis }> {
  const redis = new FakeRedis();
  const settings = await settingsServiceOf(
    switchesOn([VendorPlatform.X, VendorPlatform.FACEBOOK], caps),
  );
  return { spend: new VendorSpendService(redis.asService(), settings), redis };
}
const held = (value: VendorReservation | VendorSkipReason): value is VendorReservation =>
  typeof value !== 'string';

describe('VendorSpendService money caps', () => {
  it('holds money for a call and gives the difference back when the real charge is lower', async () => {
    const { spend, redis } = await serviceOf();
    const reservation = await spend.reserve('job-1', VendorPlatform.X, 100_000);
    expect(held(reservation)).toBe(true);
    expect(await spend.jobSpent('job-1')).toBe(100_000);
    await spend.settle(reservation as VendorReservation, 20_000);
    expect(await spend.jobSpent('job-1')).toBe(20_000);
    expect(redis.total('day:')).toBe(20_000);
  });

  it('skips at the job cap and leaves nothing held', async () => {
    const { spend } = await serviceOf();
    expect(held(await spend.reserve('job-1', VendorPlatform.X, 200_000))).toBe(true);
    expect(await spend.reserve('job-1', VendorPlatform.X, 200_000)).toBe(VendorSkipReason.JOB_CAP);
    expect(await spend.jobSpent('job-1')).toBe(200_000);
  });

  it('skips at the day cap across jobs', async () => {
    const { spend } = await serviceOf({ ...CAPS, 'research.vendorDayCapMicroUsd': '250000' });
    expect(held(await spend.reserve('a', VendorPlatform.X, 200_000))).toBe(true);
    expect(await spend.reserve('b', VendorPlatform.X, 200_000)).toBe(VendorSkipReason.DAY_CAP);
    expect(await spend.jobSpent('b')).toBe(0);
  });

  it('gives Facebook its own caps on top of the general ones, and hands back what it held', async () => {
    const { spend, redis } = await serviceOf();
    expect(await spend.reserve('job', VendorPlatform.FACEBOOK, 120_000)).toBe(
      VendorSkipReason.JOB_CAP,
    );
    expect(redis.total('')).toBe(0);
    expect(held(await spend.reserve('job', VendorPlatform.FACEBOOK, 90_000))).toBe(true);
    // The Facebook day cap (150k) stops a second job before the general day cap (1M) would.
    expect(await spend.reserve('job-2', VendorPlatform.FACEBOOK, 90_000)).toBe(
      VendorSkipReason.DAY_CAP,
    );
    // Other platforms are not touched by Facebook's cap.
    expect(held(await spend.reserve('job-2', VendorPlatform.X, 90_000))).toBe(true);
  });

  it('refuses everything when a cap is 0, and a hold larger than the cap', async () => {
    const { spend } = await serviceOf({ ...CAPS, 'research.vendorFacebookJobCapMicroUsd': '0' });
    expect(await spend.reserve('j', VendorPlatform.FACEBOOK, 1)).toBe(VendorSkipReason.JOB_CAP);
    expect(await spend.reserve('j', VendorPlatform.X, 400_000)).toBe(VendorSkipReason.JOB_CAP);
  });

  it('never lets concurrent jobs pass a cap (40 callers, a cap for 5)', async () => {
    const { spend, redis } = await serviceOf({
      ...CAPS,
      'research.vendorDayCapMicroUsd': '500000',
      'research.vendorJobCapMicroUsd': '500000',
    });
    const results = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        spend.reserve(`job-${String(i)}`, VendorPlatform.X, 100_000),
      ),
    );
    expect(results.filter(held)).toHaveLength(5);
    expect(results.filter((r) => r === VendorSkipReason.DAY_CAP).length).toBeGreaterThan(0);
    // What is held now is exactly the five calls: every refused caller handed its hold back.
    const day = [...redis.counters.entries()].find(
      ([k]) => k.includes('day:') && k.endsWith(':all'),
    );
    expect(day?.[1]).toBe(500_000);
  });

  it('never lets one job pass its cap when it runs several platforms at once', async () => {
    const { spend } = await serviceOf();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => spend.reserve('same-job', VendorPlatform.X, 100_000)),
    );
    expect(results.filter(held)).toHaveLength(3);
    expect(await spend.jobSpent('same-job')).toBe(300_000);
  });

  it('fails closed when the counter cannot be read, and holds nothing', async () => {
    const { spend, redis } = await serviceOf();
    redis.down = true;
    expect(await spend.reserve('job', VendorPlatform.X, 1_000)).toBe(
      VendorSkipReason.CAP_UNREADABLE,
    );
    expect(await spend.jobSpent('job')).toBeNull();
  });

  it('books a charge above the hold (a vendor that overcharged is counted, not hidden)', async () => {
    const { spend } = await serviceOf();
    const reservation = (await spend.reserve('job', VendorPlatform.X, 50_000)) as VendorReservation;
    await spend.settle(reservation, 80_000);
    expect(await spend.jobSpent('job')).toBe(80_000);
  });
});

describe('VendorSpendService day total', () => {
  it('reads what every vendor read has spent today, without moving it', async () => {
    const { spend } = await serviceOf();
    expect(await spend.daySpent()).toBe(0);
    const reservation = await spend.reserve('job-1', VendorPlatform.X, 100_000);
    await spend.settle(reservation as VendorReservation, 30_000);
    expect(await spend.daySpent()).toBe(30_000);
    expect(await spend.daySpent()).toBe(30_000);
  });

  it('reads null, not zero, when the counter cannot be read', async () => {
    const { spend, redis } = await serviceOf();
    redis.down = true;
    expect(await spend.daySpent()).toBeNull();
  });
});
