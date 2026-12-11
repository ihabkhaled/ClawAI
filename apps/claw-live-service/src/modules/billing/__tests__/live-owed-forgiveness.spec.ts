// An owed charge still uncollected after 30 days is forgiven (owner 2026-12-11): never collected
// afterwards, kept as a FORGIVEN row, logged without user data. The real repository, collector,
// collect manager and PaygMeter run here over a fake auth and a fake database.

import { Logger } from '@nestjs/common';
import { PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';

import { FakeAuthCredit } from '../../highlights/billing/__tests__/helpers/fake-auth-credit.helper';
import { LiveOwedCollectManager } from '../managers/live-owed-collect.manager';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import { LiveOwedCollectorService } from '../services/live-owed-collector.service';
import { FakeLiveMoneyDb } from './support/fake-live-money-db';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

const PRICE = 20_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

async function world() {
  const db = new FakeLiveMoneyDb();
  const auth = new FakeAuthCredit();
  vi.stubGlobal('fetch', auth.fetch);
  const prisma = db.asPrisma();
  const owed = new LiveOwedChargeRepository(prisma);
  const debits = { debits: vi.fn(async () => (auth.down ? null : new Map([['owed', 0]]))) };
  const meter = new PaygMeter({ authServiceUrl: 'http://auth.test', interServiceToken: 'token' });
  const collect = new LiveOwedCollectManager(owed, {} as never, meter, debits as never);
  const collector = new LiveOwedCollectorService(owed, collect);
  await owed.add(prisma as never, {
    chargeKey: 'live:sess1:0',
    userId: 'user1',
    surface: PaygSurface.LIVE_INTELLIGENCE,
    microUsd: BigInt(PRICE),
    nextAttemptAt: new Date(),
  });
  const tickAfter = async (milliseconds: number): Promise<void> => {
    vi.advanceTimersByTime(milliseconds);
    await collector.tick(new Date());
  };
  return { db, auth, owed, tickAfter };
}

describe('an owed charge is forgiven after 30 days', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('still collects on day 29', async () => {
    const { db, auth, tickAfter } = await world();
    auth.down = true;
    await tickAfter(HOUR);
    auth.down = false;

    await tickAfter(29 * DAY);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it('never collects after 30 days, and keeps the row as the record', async () => {
    const { db, auth, tickAfter } = await world();
    auth.balanceMicroUsd = 0;
    await tickAfter(HOUR);

    await tickAfter(31 * DAY);
    auth.balanceMicroUsd = 1_000_000;
    const requests = auth.requests.length;
    await tickAfter(DAY);
    await tickAfter(30 * DAY);

    expect(auth.requests).toHaveLength(requests);
    expect(auth.paidMicroUsd()).toBe(0);
    expect(db.owed).toEqual([
      expect.objectContaining({
        chargeKey: 'live:sess1:0',
        microUsd: BigInt(PRICE),
        outcome: 'FORGIVEN',
        settledAt: expect.any(Date),
      }),
    ]);
  });

  it('stops attempting at 30 days and writes the forgiveness an hour later', async () => {
    const { db, auth, tickAfter } = await world();

    await tickAfter(30 * DAY);

    expect(auth.requests).toHaveLength(0);
    expect(db.owed[0]?.['settledAt']).toBeNull();

    await tickAfter(HOUR);

    expect(db.owed[0]?.['outcome']).toBe('FORGIVEN');
    expect(auth.requests).toHaveLength(0);
  });

  it('takes nothing when the row is forgiven in the middle of an attempt', async () => {
    const { db, auth, owed, tickAfter } = await world();
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      const reply = await auth.fetch(url, init);
      // Another replica forgives the row while auth is taking the hold.
      if (url.endsWith('/reserve')) await owed.forgive(new Date(), new Date());
      return reply;
    });

    await tickAfter(HOUR);

    expect(auth.paidMicroUsd()).toBe(0);
    expect(auth.openHolds()).toHaveLength(0);
    expect(db.owed).toEqual([
      expect.objectContaining({ outcome: 'FORGIVEN', reservationId: null }),
    ]);
  });

  it('leaves a collected row as collected', async () => {
    const { db, tickAfter } = await world();
    await tickAfter(HOUR);

    await tickAfter(40 * DAY);

    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it('logs how many were forgiven and nothing about whose they were', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn');
    const { tickAfter } = await world();

    await tickAfter(31 * DAY);
    await tickAfter(DAY);

    expect(warn.mock.calls).toEqual([['forgave uncollected charges olderThanDays=30 count=1']]);
  });
});
