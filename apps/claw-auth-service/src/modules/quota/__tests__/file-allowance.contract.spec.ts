// The reserve and settle wire shapes, proven between the real parties over HTTP:
//  - auth-service: the real controller, services and repository (only the table is in memory);
//  - file-service: `runWithFileAllowance` over `EntitlementsAdapter`, the shared code its broker and chat call;
//  - file-generation-service: its own `FileGenerationAllowance`, which writes the calls by hand.
// The callers are loaded from their source by path: auth-service does not depend on either.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CachedSettingsReader } from '@claw/shared-settings';
import { vi } from 'vitest';

import { type FeatureUsageRecord, PlanFeatureKey } from '../../../generated/prisma';
import { EntitlementsService } from '../../entitlements/services/entitlements.service';
import { FileTryRefundService } from '../../entitlements/services/file-try-refund.service';
import { SettledUsagePricingService } from '../../entitlements/services/settled-usage-pricing.service';
import { PlanBillingRepository } from '../../plans/repositories/plan-billing.repository';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../tunable-settings/__tests__/support/settings-reader.helper';
import { QuotaInternalController } from '../controllers/quota-internal.controller';
import { FeatureUsageRepository } from '../repositories/feature-usage.repository';
import { FeaturePolicyService } from '../services/feature-policy.service';
import { FeatureUsageConsumptionService } from '../services/feature-usage-consumption.service';
import { QuotaService } from '../services/quota.service';
import { UnbilledThinkingService } from '../services/unbilled-thinking.service';
import { createMemoryFeatureLedger } from './support/memory-feature-ledger.helper';

const TOKEN = 'contract-token';
const REPO = join(import.meta.dirname, '../../../../../..');
const SHARED = join(REPO, 'packages/shared-entitlements/src');
const FILE_GENERATION = join(REPO, 'apps/claw-file-generation-service/src');
const FILE_GENERATION_CONSTANTS = join(
  FILE_GENERATION,
  'modules/file-generation/constants/file-generation-queue.constants.ts',
);

const caller = vi.hoisted(() => ({ authUrl: '' }));

vi.mock('../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ INTER_SERVICE_AUTH_TOKEN: TOKEN }) },
}));

type Answer = Record<string, unknown> & { allowed: boolean; reservationId?: string | null };
type Adapter = {
  reserveFeatureUsage: (input: object) => Promise<Answer>;
  settleFeatureUsage: (
    id: string,
    outcome: string,
    details?: object,
  ) => Promise<{ settled: boolean }>;
  renewFeatureLease: (id: string, leaseOwner: string) => Promise<{ renewed: boolean }>;
};
type Shared = {
  EntitlementsAdapter: new (options: object) => Adapter;
  runWithFileAllowance: (input: object) => Promise<Record<string, unknown>>;
  fileReservationKey: (parts: object) => string;
};
type Hold = { eventId: string; reservationId: string; pending: boolean; delivered: boolean };
type FileGenerationAllowance = {
  settle: (generationId: string, outcome: string) => Promise<void>;
  reserveForRetry: (generationId: string, userId: string, retry: number) => Promise<Answer>;
  releaseUnused: (generationId: string, reservationId: string) => Promise<void>;
};
type LedgerClient = {
  $transaction: (run: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
  $executeRaw: () => Promise<number>;
  featureUsageRecord: { findUnique: (query: object) => Promise<FeatureUsageRecord | null> };
};

/**
 * Makes the in-memory table behave as Postgres does when transactions overlap: none reads before all
 * `parties` have started, a read is a copy, and `pg_advisory_xact_lock` is held until the commit.
 */
const contend = (client: LedgerClient, parties: number): (() => void) => {
  const read = client.featureUsageRecord.findUnique;
  let waiting = parties;
  let open = (): void => {};
  const allStarted = new Promise<void>((resolve) => {
    open = resolve;
  });
  let lock: Promise<void> = Promise.resolve();
  const reads = vi
    .spyOn(client.featureUsageRecord, 'findUnique')
    .mockImplementation(async (query) => {
      const row = await read(query);
      return row === null ? null : { ...row };
    });
  const transactions = vi.spyOn(client, '$transaction').mockImplementation(async (run) => {
    let unlock = (): void => {};
    const $executeRaw = async (): Promise<number> => {
      const held = lock;
      lock = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      await held;
      return 1;
    };
    waiting -= 1;
    if (waiting === 0) open();
    await allStarted;
    try {
      return await run({ ...client, $executeRaw });
    } finally {
      unlock();
    }
  });
  return () => {
    reads.mockRestore();
    transactions.mockRestore();
  };
};

describe('file-service, file-generation-service and auth-service agree on reserve and settle', () => {
  const ledger = createMemoryFeatureLedger();
  let app: INestApplication;
  let shared: Shared;
  let adapter: Adapter;
  let FileGenerationAllowanceClass: new (repository: object) => FileGenerationAllowance;

  beforeAll(async () => {
    const settings = await createLoadedSettingsReader(async () => [
      storedRow('auth.fileTransformsPerDayDefault', '2'),
      storedRow('auth.fileGenerationsPerDayDefault', '2'),
      storedRow('auth.fileFailuresPerHour', '3'),
      storedRow('auth.fileReservationLeaseSeconds', '60'),
    ]);
    const entitlements = {
      getEnforcedForUser: async (userId: string) => ({
        isAdmin: userId === 'admin',
        plan: { id: 'custom' },
      }),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [QuotaInternalController],
      providers: [
        FeatureUsageConsumptionService,
        FeaturePolicyService,
        { provide: FeatureUsageRepository, useValue: new FeatureUsageRepository(ledger.prisma) },
        { provide: PlanBillingRepository, useValue: { findFeatureRule: async () => null } },
        { provide: CachedSettingsReader, useValue: settings },
        { provide: EntitlementsService, useValue: entitlements },
        { provide: QuotaService, useValue: {} },
        { provide: UnbilledThinkingService, useValue: {} },
        { provide: FileTryRefundService, useValue: {} },
        { provide: SettledUsagePricingService, useValue: { price: () => Promise.resolve(null) } },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    await app.listen(0, '127.0.0.1');
    caller.authUrl = await app.getUrl();
    // A process that names any service (CI does) may call only the hosts it names (`assertSafeRequestUrl`).
    vi.stubEnv('AUTH_SERVICE_URL', caller.authUrl);

    shared = {
      ...(await import(join(SHARED, 'entitlements-adapter.ts'))),
      ...(await import(join(SHARED, 'file-allowance.ts'))),
    } as Shared;
    adapter = new shared.EntitlementsAdapter({
      authServiceUrl: caller.authUrl,
      serviceToken: TOKEN,
    });

    vi.doMock(join(FILE_GENERATION, 'app/config/app.config.ts'), () => ({
      AppConfig: {
        get: () => ({ AUTH_SERVICE_URL: caller.authUrl, INTER_SERVICE_AUTH_TOKEN: TOKEN }),
      },
    }));
    // The constants file also builds lists from that service's generated Prisma client, which is not
    // generated in this workspace's CI job, so the one value used is read from its text.
    const feature = /FILE_ALLOWANCE_FEATURE = '(\w+)'/u.exec(
      readFileSync(FILE_GENERATION_CONSTANTS, 'utf8'),
    )?.[1];
    vi.doMock(FILE_GENERATION_CONSTANTS, () => ({ FILE_ALLOWANCE_FEATURE: feature }));
    const allowance = (await import(
      join(FILE_GENERATION, 'modules/file-generation/services/file-generation-allowance.ts')
    )) as { FileGenerationAllowance: typeof FileGenerationAllowanceClass };
    FileGenerationAllowanceClass = allowance.FileGenerationAllowance;
  });

  afterAll(async () => {
    vi.doUnmock(join(FILE_GENERATION, 'app/config/app.config.ts'));
    vi.doUnmock(FILE_GENERATION_CONSTANTS);
    vi.unstubAllEnvs();
    vi.resetModules();
    await app.close();
  });

  beforeEach(() => {
    ledger.rows.length = 0;
  });

  const states = (): string[] => ledger.rows.map((row) => row.state);

  describe('file-service', () => {
    const run = (operationIndex: number, verified = true, userId = 'u1') => {
      const work = vi.fn(async () => ({ verified, value: 'file' }));
      const onSettleError = vi.fn();
      const outcome = shared.runWithFileAllowance({
        adapter,
        userId,
        feature: 'FILE_TRANSFORM',
        requestId: shared.fileReservationKey({
          userMessageId: 'm1',
          operationIndex,
          regenerateCounter: 0,
        }),
        work,
        onSettleError,
      });
      return { outcome, work, onSettleError };
    };

    it('counts a verified file once and never repeats a delivered request', async () => {
      const first = run(0);
      await expect(first.outcome).resolves.toEqual({
        allowed: true,
        verified: true,
        value: 'file',
      });
      expect(first.onSettleError).not.toHaveBeenCalled();
      expect(states()).toEqual(['CONSUMED']);

      const again = run(0);
      await expect(again.outcome).resolves.toEqual({ allowed: false, duplicate: 'CONSUMED' });
      expect(again.work).not.toHaveBeenCalled();
    });

    it('does not run a request that is still running', async () => {
      await adapter.reserveFeatureUsage({
        userId: 'u1',
        feature: 'FILE_TRANSFORM',
        requestId: 'file:m1:0:0',
      });

      const second = run(0);

      await expect(second.outcome).resolves.toEqual({ allowed: false, duplicate: 'RESERVED' });
      expect(second.work).not.toHaveBeenCalled();
    });

    it('refuses past the day with exactly the shared fields', async () => {
      await run(0).outcome;
      await run(1).outcome;

      await expect(run(2).outcome).resolves.toEqual({
        allowed: false,
        reservation: {
          allowed: false,
          reason: 'FEATURE_TRIAL_EXHAUSTED',
          used: 2,
          limit: 2,
          window: 'DAY',
        },
      });
    });

    it('a failed file costs no slot, but repeated failures stop for an hour', async () => {
      for (const index of [0, 1, 2]) {
        await expect(run(index, false).outcome).resolves.toMatchObject({ verified: false });
      }
      expect(states()).toEqual(['RELEASED', 'RELEASED', 'RELEASED']);

      const next = run(3);
      await expect(next.outcome).resolves.toMatchObject({
        allowed: false,
        reservation: { used: 3, limit: 3, window: 'HOUR' },
      });
      expect(next.work).not.toHaveBeenCalled();
      await expect(run(3, true, 'u2').outcome).resolves.toMatchObject({ verified: true });

      for (const row of ledger.rows) row.releasedAt = new Date(Date.now() - 2 * 3_600_000);
      await expect(run(3).outcome).resolves.toMatchObject({ verified: true });
    });

    it('work handed over, stopped by the user or never started is not a failure, a failure is', async () => {
      const run3 = async (reason: string | undefined) => {
        for (const index of [0, 1, 2]) {
          const { reservationId } = await adapter.reserveFeatureUsage({
            userId: 'u1',
            feature: 'FILE_TRANSFORM',
            requestId: `${String(reason)}:${String(index)}`,
          });
          await adapter.settleFeatureUsage(String(reservationId), 'RELEASE', { reason });
        }
      };
      await run3('HANDED_OVER');
      await run3('CANCELLED');
      await run3('BUSY');
      expect(states()).toEqual(Array.from({ length: 9 }, () => 'RELEASED'));
      await expect(run(0).outcome).resolves.toMatchObject({ allowed: true });

      await run3(undefined);
      await expect(run(1).outcome).resolves.toMatchObject({
        allowed: false,
        reservation: { used: 3, window: 'HOUR' },
      });
    });

    it('a reason never hides a delivered file, and an unknown one still gives the slot back as a failure', async () => {
      const hold = async (requestId: string) =>
        String(
          (
            await adapter.reserveFeatureUsage({
              userId: 'u1',
              feature: 'FILE_TRANSFORM',
              requestId,
            })
          ).reservationId,
        );
      const delivered = await hold('a');
      await adapter.settleFeatureUsage(delivered, 'CONSUME', { reason: 'BUSY' });
      await adapter.settleFeatureUsage(delivered, 'RELEASE', { reason: 'BUSY' });
      await adapter.settleFeatureUsage(await hold('b'), 'RELEASE', { reason: 'NEXT_RELEASE' });

      expect(ledger.rows).toMatchObject([
        { state: 'CONSUMED' },
        { state: 'RELEASED', releaseReason: null },
      ]);
    });

    it('a run handed over once and failed on its next try is a failure', async () => {
      const again = { userId: 'u1', feature: 'FILE_TRANSFORM', requestId: 'same' };
      const { reservationId } = await adapter.reserveFeatureUsage(again);
      await adapter.settleFeatureUsage(String(reservationId), 'RELEASE', { reason: 'HANDED_OVER' });
      await adapter.reserveFeatureUsage(again);
      await adapter.settleFeatureUsage(String(reservationId), 'RELEASE');

      expect(ledger.rows).toMatchObject([{ state: 'RELEASED', releaseReason: null }]);
    });

    describe('the lease of a running job', () => {
      const work = { userId: 'u1', feature: 'FILE_GENERATION', requestId: 'file:m1:0:0' };
      const reserve = (leaseOwner?: string) => adapter.reserveFeatureUsage({ ...work, leaseOwner });
      const expire = () => {
        for (const row of ledger.rows) row.leaseExpiresAt = new Date(Date.now() - 1);
      };

      it('a repeat learns that the first run lives, and for how long at most', async () => {
        await expect(reserve('a')).resolves.toMatchObject({ existing: null, leaseSeconds: 60 });

        const repeat = await reserve('b');
        expect(repeat).toMatchObject({ allowed: true, existing: 'RESERVED' });
        expect(repeat['leaseSeconds']).toBeGreaterThan(0);
        expect(repeat['leaseSeconds']).toBeLessThanOrEqual(60);
      });

      it('takes over the hold of a run whose owner died, once, without a second slot', async () => {
        const first = await reserve('a');
        expire();
        const restore = contend(ledger.prisma as unknown as LedgerClient, 2);

        // Either repeat may reach the server first, so the winner is found, not assumed.
        const owners = ['b', 'c'];
        const answers = await Promise.all(owners.map((owner) => reserve(owner))).finally(restore);

        const winners = answers.filter((answer) => answer['takenOver'] === true);
        expect(winners).toEqual([
          expect.objectContaining({
            reservationId: first.reservationId,
            existing: null,
            leaseSeconds: 60,
          }),
        ]);
        const others = answers.filter((answer) => answer['takenOver'] === undefined);
        expect(others).toEqual([
          expect.objectContaining({ reservationId: first.reservationId, existing: 'RESERVED' }),
        ]);
        expect(ledger.rows).toHaveLength(1);
        expect(ledger.rows[0]?.leaseOwner).toBe(owners[answers.indexOf(winners[0]!)]);
      });

      it('an owner that keeps renewing is never taken over; one that lost the hold cannot renew or give it back', async () => {
        const id = String((await reserve('a')).reservationId);
        expire();
        await expect(adapter.renewFeatureLease(id, 'a')).resolves.toEqual({ renewed: true });
        await expect(reserve('b')).resolves.toMatchObject({ existing: 'RESERVED' });

        expire();
        await reserve('b');
        await expect(adapter.renewFeatureLease(id, 'a')).resolves.toEqual({ renewed: false });
        await expect(
          adapter.settleFeatureUsage(id, 'RELEASE', { leaseOwner: 'a' }),
        ).resolves.toEqual({ settled: false });
        await expect(
          adapter.settleFeatureUsage(id, 'CONSUME', { leaseOwner: 'b' }),
        ).resolves.toEqual({ settled: true });
      });

      it('a hold without a lease, or a caller that asks for none, works as before', async () => {
        await reserve();
        const repeat = await reserve('b');
        expect(repeat).toMatchObject({ existing: 'RESERVED', leaseSeconds: null });
        expire();
        await expect(reserve()).resolves.toMatchObject({ existing: 'RESERVED' });
      });

      it('a live lease keeps a long job out of the stale sweep', async () => {
        await reserve('a');
        for (const row of ledger.rows) row.reservedAt = new Date(Date.now() - 2 * 3_600_000);

        await adapter.reserveFeatureUsage({ ...work, requestId: 'other' });
        expect(states()).toEqual(['RESERVED', 'RESERVED']);

        expire();
        await adapter.reserveFeatureUsage({ ...work, requestId: 'third' });
        expect(ledger.rows[0]?.state).toBe('RELEASED');
      });

      it('a delivered run stays delivered, whatever its lease says', async () => {
        const id = String((await reserve('a')).reservationId);
        await adapter.settleFeatureUsage(id, 'CONSUME');
        expire();
        await expect(reserve('b')).resolves.toMatchObject({ existing: 'CONSUMED' });
      });

      it('runWithFileAllowance renews while it works, and a dead one is run again', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        const seen: unknown[] = [];
        const request = { adapter, ...work };
        const first = shared.runWithFileAllowance({
          ...request,
          work: async () => {
            expire();
            // The heartbeat runs at a third of the lease; one beat is enough to be alive again.
            await vi.advanceTimersByTimeAsync(20_001);
            await vi.waitFor(() =>
              expect(ledger.rows[0]?.leaseExpiresAt?.getTime()).toBeGreaterThan(Date.now()),
            );
            seen.push(await shared.runWithFileAllowance({ ...request, work: vi.fn() }));
            return { verified: true, value: 'file' };
          },
        });
        await expect(first).resolves.toMatchObject({ allowed: true, value: 'file' });
        expect(seen).toEqual([{ allowed: false, duplicate: 'RESERVED' }]);

        const died = { ...request, requestId: 'file:m1:1:0' };
        await adapter.reserveFeatureUsage({
          ...work,
          requestId: died.requestId,
          leaseOwner: 'dead',
        });
        ledger.rows.at(-1)!.leaseExpiresAt = new Date(Date.now() - 1);
        const again = vi.fn(async () => ({ verified: true, value: 'file' }));
        await expect(shared.runWithFileAllowance({ ...died, work: again })).resolves.toMatchObject({
          allowed: true,
        });
        expect(again).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
        vi.useRealTimers();
      });
    });

    it('reports a delivered file whose hold was gone, from the `settled` answer', async () => {
      const onSettleError = vi.fn();
      await shared.runWithFileAllowance({
        adapter,
        userId: 'u1',
        feature: 'FILE_TRANSFORM',
        requestId: 'file:m1:0:0',
        onSettleError,
        work: async () => {
          await expect(adapter.settleFeatureUsage('hold-1', 'RELEASE')).resolves.toEqual({
            settled: true,
          });
          return { verified: true, value: 'file' };
        },
      });

      expect(onSettleError).toHaveBeenCalledWith(expect.any(Error), 'CONSUME');
      expect(states()).toEqual(['RELEASED']);
    });

    it('answers an administrator with nothing to settle', async () => {
      const admin = run(0, true, 'admin');
      await expect(admin.outcome).resolves.toMatchObject({ allowed: true, verified: true });
      expect(admin.onSettleError).not.toHaveBeenCalled();
    });
  });

  describe('file-generation-service', () => {
    /** One job whose event log starts with the holds given. */
    const jobHolding = (...reservationIds: string[]) => {
      const holds: Hold[] = reservationIds.map((reservationId, index) => ({
        eventId: `event-${String(index)}`,
        reservationId,
        pending: true,
        delivered: false,
      }));
      const repository = {
        findPendingReservations: async () => holds.filter((hold) => hold.pending),
        findReservationFeature: async () => (holds.length === 0 ? null : { feature: undefined }),
        countFlaggedEvents: async () => holds.filter((hold) => hold.delivered).length,
        hasReservation: async () => false,
        updateEventPayload: async (eventId: string, payload: Partial<Hold>) => {
          Object.assign(holds.find((hold) => hold.eventId === eventId) as Hold, payload);
        },
      };
      return { holds, allowance: new FileGenerationAllowanceClass(repository) };
    };
    const chatReserves = async (requestId: string): Promise<string> => {
      const answer = await adapter.reserveFeatureUsage({
        userId: 'u1',
        feature: 'FILE_GENERATION',
        requestId,
      });
      expect(answer).toEqual({
        allowed: true,
        reservationId: expect.any(String),
        existing: null,
      });
      return String(answer.reservationId);
    };

    it.each([
      ['CONSUME', 'CONSUMED'],
      ['RELEASE', 'RELEASED'],
    ])('%s settles the hold chat took and leaves nothing pending', async (outcome, state) => {
      const { holds, allowance } = jobHolding(await chatReserves('file:m2:0:0'));

      await allowance.settle('g1', outcome);

      expect(states()).toEqual([state]);
      expect(holds.map((hold) => hold.pending)).toEqual([false]);
    });

    it('a retry after a failure gives the old hold back and takes one new one', async () => {
      const { allowance } = jobHolding(await chatReserves('file:m2:0:0'));

      await expect(allowance.reserveForRetry('g1', 'u1', 1)).resolves.toMatchObject({
        allowed: true,
        reservationId: 'hold-2',
      });
      expect(states()).toEqual(['RELEASED', 'RESERVED']);
      expect(ledger.rows[1]).toMatchObject({
        feature: 'FILE_GENERATION',
        requestId: 'file:g1:retry:1',
      });
    });

    it('gives back a retry that did not queue the job', async () => {
      const id = await chatReserves('file:m2:0:0');
      await jobHolding().allowance.releaseUnused('g1', id);
      expect(states()).toEqual(['RELEASED']);
    });

    it('reads the refusal of a used-up day', async () => {
      const { allowance } = jobHolding(await chatReserves('file:m2:0:0'));
      for (const requestId of ['file:m3:0:0', 'file:m4:0:0']) {
        const other = { userId: 'u1', feature: PlanFeatureKey.FILE_GENERATION, requestId };
        ledger.rows.push({ ...(ledger.rows[0] as FeatureUsageRecord), ...other, id: requestId });
      }

      await expect(allowance.reserveForRetry('g1', 'u1', 1)).resolves.toMatchObject({
        allowed: false,
        used: 2,
        limit: 2,
        window: 'DAY',
      });
    });
  });
});
