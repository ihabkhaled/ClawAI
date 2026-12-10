// Delivered Live usage must be collected however long auth-service or this service is down, and
// never twice. The real billing service, settlement, owed-charge outbox, collector and PaygMeter
// run here; auth's credit routes and the database are fakes with auth's real rules (a hold is
// reused only while open, finalize settles once, the sweeper releases after 15 minutes).

import { PaygMeter } from '@claw/shared-entitlements';
import { PaygSurface } from '@claw/shared-types';

import { FeatureAccessUnavailableException } from '../../../common/errors/feature-access.exceptions';
import { HighlightChargeKind, LiveSessionState } from '../../../generated/prisma';
import { FakeAuthCredit } from '../../highlights/billing/__tests__/helpers/fake-auth-credit.helper';
import { highlightOwedCharge } from '../../highlights/billing/utilities/highlight-owed-charge.utility';
import { LiveBlockSettlementManager } from '../managers/live-block-settlement.manager';
import { LiveOwedCollectManager } from '../managers/live-owed-collect.manager';
import { LiveOwedPricingManager } from '../managers/live-owed-pricing.manager';
import { LivePaidBlockManager } from '../managers/live-paid-block.manager';
import { LiveBillingRepository } from '../repositories/live-billing.repository';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import { BillingService } from '../services/billing.service';
import { LiveOwedCollectorService } from '../services/live-owed-collector.service';
import type { LiveBillableSession } from '../types/live-billing.types';
import { FakeLiveMoneyDb } from './support/fake-live-money-db';

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth.test', INTER_SERVICE_AUTH_TOKEN: 'token' }),
  },
}));

const PRICE = 20_000;
const HOUR = 3_600_000;
const policy = { version: 7, config: { graceSeconds: 60 } };

function world(freeSecondsPerMonth = 0) {
  const db = new FakeLiveMoneyDb();
  const auth = new FakeAuthCredit();
  const prisma = db.asPrisma();
  const repository = new LiveBillingRepository(prisma);
  const owed = new LiveOwedChargeRepository(prisma);
  const meter = new PaygMeter({ authServiceUrl: 'http://auth.test', interServiceToken: 'token' });
  let failures = 0;
  const redis = {
    incr: vi.fn(async () => (failures += 1)),
    expire: vi.fn(),
    del: vi.fn(async () => {
      failures = 0;
    }),
  };
  const policies = { active: vi.fn().mockResolvedValue(policy) };
  const plans = {
    planPolicy: vi.fn(async () => {
      if (plansDown.value) throw new FeatureAccessUnavailableException();
      return { freeSecondsPerMonth, paidMicroUsdPerMinute: PRICE };
    }),
  };
  const plansDown = { value: false };
  const settlement = new LiveBlockSettlementManager(
    repository,
    new LivePaidBlockManager(meter, redis as never),
    { publish: vi.fn() } as never,
    owed,
  );
  const billing = new BillingService(policies as never, plans as never, repository, settlement);
  const debits = {
    debits: vi.fn(
      async (
        userId: string,
        _since: Date,
        groups: Array<{ key: string; requestIds: string[] }>,
      ) => {
        if (auth.down) return null;
        return new Map(
          groups.map((group) => [
            group.key,
            auth.holds
              .filter((hold) => hold.userId === userId && group.requestIds.includes(hold.requestId))
              .reduce((total, hold) => total + hold.chargedMicroUsd, 0),
          ]),
        );
      },
    ),
  };
  const collect = new LiveOwedCollectManager(
    owed,
    new LiveOwedPricingManager(policies as never, plans as never, repository, owed),
    meter,
    debits as never,
  );
  // A restarted service: a new collector over the same rows.
  const collector = (): LiveOwedCollectorService => new LiveOwedCollectorService(owed, collect);
  const settle = async (final = false): Promise<unknown> => {
    const session = db.sessions[0] as unknown as LiveBillableSession;
    return billing.settleBlock({ ...session }, Math.min(60, session.pendingSeconds), { final });
  };
  /** Runs the collector once an hour for `hours` hours. */
  const run = async (hours: number): Promise<void> => {
    for (let index = 0; index < hours; index += 1) {
      vi.advanceTimersByTime(HOUR);
      await collector().tick(new Date());
    }
  };
  return { db, auth, settle, run, collector, plansDown, debits, owed, meter, prisma };
}

describe('delivered Live usage survives an outage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T12:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function connect(auth: FakeAuthCredit): void {
    vi.stubGlobal('fetch', auth.fetch);
  }

  it('charges a normal paid block once and leaves nothing owed', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession();

    await settle();
    await run(5);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(auth.holds).toHaveLength(1);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it('collects a block whose finalize failed, while the hold is still open', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession();
    auth.failFinalize = 1;

    await settle();
    expect(auth.paidMicroUsd()).toBe(0);
    await run(1);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(auth.holds).toHaveLength(1);
  });

  it('collects once after auth was down so long that it released the hold', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession();
    auth.failFinalize = 1;
    await settle();
    auth.down = true;
    await run(48);
    auth.sweep();
    auth.down = false;

    await run(24);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it('never charges twice when the finalize succeeded but its answer was lost', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession();
    vi.stubGlobal('fetch', async (url: string, init: { body: string }) => {
      const reply = await auth.fetch(url, init);
      if (url.endsWith('/finalize')) throw new Error('connection reset');
      return reply;
    });
    await settle();
    connect(auth);

    await run(48);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(auth.holds).toHaveLength(1);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'COLLECTED' })]);
  });

  it('does not take a second hold while the wallet record cannot be read', async () => {
    const { db, auth, settle, run, debits } = world();
    connect(auth);
    db.addSession();
    auth.failFinalize = 1;
    await settle();
    auth.sweep();
    debits.debits.mockResolvedValue(null);

    await run(24);

    expect(auth.holds).toHaveLength(1);
    expect(db.owed[0]?.['settledAt']).toBeNull();
  });

  it('keeps the delivered seconds when the meter stays unreachable, and collects them later', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession({ pendingSeconds: 180 });
    auth.down = true;
    await settle();
    await settle();
    await settle();
    expect(db.sessions[0]).toMatchObject({ state: LiveSessionState.EXHAUSTED, pendingSeconds: 0 });
    auth.down = false;

    await run(2);

    expect(auth.paidMicroUsd()).toBe(3 * PRICE);
  });

  it('keeps what a session owed when it closes while the meter is down', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession({ pendingSeconds: 30 });
    auth.down = true;
    await settle(true);
    // Closed: the session is gone from every loop.
    db.sessions = [];
    await run(72);
    auth.down = false;

    await run(24);

    expect(auth.paidMicroUsd()).toBe(PRICE / 2);
  });

  it('never bills past the spending cap', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession({ pendingSeconds: 180, spendingCapMicroUsd: 25_000n });
    auth.down = true;
    await settle(true);
    auth.down = false;

    await run(2);

    expect(auth.paidMicroUsd()).toBe(25_000);
  });

  it('prices a session closed while the plan was unknown once the plan can be read', async () => {
    const { db, auth, settle, run, plansDown } = world(20);
    connect(auth);
    db.addSession({ pendingSeconds: 50 });
    plansDown.value = true;
    await settle(true);
    expect(db.sessions[0]).toMatchObject({ pendingSeconds: 0 });
    await run(48);
    expect(auth.holds).toHaveLength(0);
    plansDown.value = false;

    await run(24);

    // 20 free seconds first, 30 paid.
    expect(db.months[0]).toMatchObject({ freeSecondsUsed: 20, paidSeconds: 30 });
    expect(auth.paidMicroUsd()).toBe(PRICE / 2);
    expect(db.charges.map((charge) => [charge['kind'], charge['seconds']])).toEqual([
      ['FREE', 20],
      ['PAID', 30],
    ]);
  });

  it('keeps unapproved time free even when it was priced late', async () => {
    const { db, auth, settle, run, plansDown } = world(0);
    connect(auth);
    db.addSession({ paidApprovedAt: null, pendingSeconds: 40 });
    plansDown.value = true;
    await settle(true);
    plansDown.value = false;

    await run(3);

    expect(auth.holds).toHaveLength(0);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'NOTHING_DUE' })]);
  });

  it('keeps retrying a user without credit and collects after a top-up', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession();
    auth.down = true;
    await settle(true);
    auth.down = false;
    auth.balanceMicroUsd = 0;
    await run(100);
    expect(auth.paidMicroUsd()).toBe(0);
    auth.balanceMicroUsd = 1_000_000;

    await run(24);

    expect(auth.paidMicroUsd()).toBe(PRICE);
  });

  it('charges once when two replicas collect at the same moment', async () => {
    const { db, auth, settle, collector } = world();
    connect(auth);
    db.addSession();
    auth.down = true;
    await settle(true);
    auth.down = false;
    vi.advanceTimersByTime(HOUR);

    await Promise.all([collector().tick(new Date()), collector().tick(new Date())]);

    expect(auth.paidMicroUsd()).toBe(PRICE);
    expect(auth.holds).toHaveLength(1);
  });

  it('collects a Highlight charge whose hold auth released, once, as HIGHLIGHT_STUDIO', async () => {
    const { auth, run, owed, meter, prisma } = world();
    connect(auth);
    const entry = {
      idempotencyKey: 'hl:rendition1:1',
      userId: 'user1',
      jobId: 'job1',
      kind: HighlightChargeKind.RENDER,
      units: 1,
      microUsd: 120_000n,
      reservationId: 'unused',
      policyVersion: 1,
    };
    const hold = await meter.reserve({
      userId: entry.userId,
      requestId: entry.idempotencyKey,
      provider: 'clawai',
      model: 'highlight-studio',
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      promptTokens: 0,
      cachedPromptTokens: 0,
      requestedMaxOutputTokens: 1,
      fixedCostMicroUsd: 120_000,
    });
    await owed.add(prisma as never, highlightOwedCharge(entry, String(hold.reservationId)));
    auth.sweep();

    await run(48);

    expect(auth.paidMicroUsd()).toBe(120_000);
    expect(auth.holds).toHaveLength(2);
    expect(auth.requests.at(-2)?.body).toMatchObject({
      surface: PaygSurface.HIGHLIGHT_STUDIO,
      requestId: 'hl:rendition1:1',
    });
  });

  it('takes nothing when auth now says the user is not metered', async () => {
    const { db, auth, settle, run } = world();
    connect(auth);
    db.addSession();
    auth.down = true;
    await settle(true);
    auth.down = false;
    auth.unmetered = true;

    await run(3);

    expect(auth.holds).toHaveLength(0);
    expect(db.owed).toEqual([expect.objectContaining({ outcome: 'WAIVED' })]);
  });
});
