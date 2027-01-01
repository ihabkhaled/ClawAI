import { openPgDatabase, type PgDatabase } from '../../__tests__/support/highlight-pg.helper';
import { requireRow } from '@claw/shared-utilities';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HighlightChargeKind } from '../../../../generated/prisma';
import { HighlightPlatformChargeCategory } from '../../contracts/enums/highlight-platform-charge-category.enum';
import { highlightPlatformChargeKey } from '../../contracts/utilities/highlight-platform-charge.utility';
import { seedJob } from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightCostRecordRepository } from '../repositories/highlight-cost-record.repository';
import { HighlightCostRecordService } from '../services/highlight-cost-record.service';

// The cost-record claim on REAL Postgres: several replicas at once, the lease, the settle age, the
// job's state and the tombstone. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a
// THROWAWAY database with the live-service migrations applied: it empties the highlight tables.

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';
const CLAIM = { take: 50, settleSeconds: 60, retrySeconds: 300 };
const OLD = new Date(Date.now() - 3_600_000);

const client = (): PgDatabase => openPgDatabase(OWNER_URL);

let owner: PgDatabase;
const replicas: PgDatabase[] = [];

const repository = (prisma: PgDatabase): HighlightCostRecordRepository =>
  new HighlightCostRecordRepository(prisma as never);

async function cost(jobId: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const created = await owner.orm.public.HighlightProviderCost.create({
    idempotencyKey: `k:${randomUUID()}`,
    jobId,
    provider: 'P',
    model: 'm',
    costMicroUsd: 10n,
    latencyMs: 1,
    createdAt: OLD,
    ...overrides,
  });
  return created.id;
}

describe.skipIf(OWNER_URL === '')('the cost-record claim on Postgres', () => {
  beforeAll(() => {
    owner = client();
    replicas.push(client(), client(), client(), client(), client(), client());
  });

  afterAll(async () => {
    await Promise.all([owner, ...replicas].map((prisma) => prisma.close()));
  });

  beforeEach(async () => {
    await owner.orm.public.HighlightProviderCost.where((row) =>
      row.id.isNotNull(),
    ).deleteAndCount();
    await owner.orm.public.HighlightUsageCharge.where((row) => row.id.isNotNull()).deleteAndCount();
    await owner.orm.public.HighlightTombstone.where((row) =>
      row.jobId.isNotNull(),
    ).deleteAndCount();
    await owner.orm.public.HighlightJob.where((row) => row.id.isNotNull()).deleteAndCount();
  });

  it('gives every row to exactly one of several replicas claiming at once', async () => {
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    const ids: string[] = [];
    for (let index = 0; index < 90; index += 1) ids.push(await cost(jobId));
    const seen: string[] = [];
    await Promise.all(
      replicas.map(async (prisma) => {
        for (let pass = 0; pass < 20; pass += 1) {
          const claimed = await repository(prisma).claim({ ...CLAIM, take: 7 });
          seen.push(...claimed.map((found) => found.id));
        }
      }),
    );
    expect(seen).toHaveLength(ids.length);
    expect(new Set(seen)).toEqual(new Set(ids));
  });

  it('takes only settled rows of finished or deleted jobs that are still due', async () => {
    const done = await seedJob(owner, { status: 'COMPLETED' });
    const running = await seedJob(owner, { status: 'RUNNING' });
    const wanted = await cost(done);
    await cost(running);
    await cost(done, { createdAt: new Date() });
    await cost(done, { platformRecordDue: false });
    await cost('unknown-job');
    await owner.orm.public.HighlightTombstone.create({
      jobId: 'gone',
      userId: 'user-9',
      jobCreatedAt: OLD,
    });
    const deleted = await cost('gone');
    const claimed = await repository(owner).claim(CLAIM);
    expect(claimed.map((found) => found.id).sort()).toEqual([wanted, deleted].sort());
    expect(claimed.find((found) => found.id === deleted)).toMatchObject({
      userId: 'user-9',
      jobStatus: null,
    });
  });

  it('reads the job facts', async () => {
    const jobId = await seedJob(owner, { status: 'FAILED' });
    await owner.orm.public.HighlightJob.where({ id: jobId }).updateFirst({ failureCode: 'X' });
    await cost(jobId);
    const [found] = await repository(owner).claim(CLAIM);
    expect(found).toMatchObject({
      jobStatus: 'FAILED',
      failureCode: 'X',
      costMicroUsd: 10n,
    });
  });

  it('holds a claimed row until its lease lapses, and drops it once marked', async () => {
    const jobId = await seedJob(owner, { status: 'CANCELLED' });
    const id = await cost(jobId);
    const rows = repository(owner);
    expect(await rows.claim(CLAIM)).toHaveLength(1);
    expect(await rows.claim(CLAIM)).toHaveLength(0);
    await owner.orm.public.HighlightProviderCost.where({ id }).updateFirst({
      platformRecordClaimedUntil: OLD,
    });
    expect(await rows.claim(CLAIM)).toHaveLength(1);
    await rows.markRecorded(id);
    const stored = await owner.orm.public.HighlightProviderCost.where({ id })
      .first()
      .then((row) => requireRow(row, 'HighlightProviderCost'));
    expect(stored.platformRecordDue).toBe(false);
    expect(Math.abs((stored.platformRecordedAt?.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
    expect(await rows.claim(CLAIM)).toHaveLength(0);
  });

  it('keeps a skipped row with its code', async () => {
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    const id = await cost(jobId);
    await repository(owner).markSkipped(id, 'PLATFORM_COST_CONFLICT');
    const stored = await owner.orm.public.HighlightProviderCost.where({ id })
      .first()
      .then((row) => requireRow(row, 'HighlightProviderCost'));
    expect(stored.platformRecordSkip).toBe('PLATFORM_COST_CONFLICT');
    expect(await repository(owner).claim(CLAIM)).toHaveLength(0);
  });

  type Sent = { requestId: string; costMicroUsd: number };
  const sent: Sent[] = [];
  const service = (prisma: PgDatabase, status = 'RECORDED'): HighlightCostRecordService =>
    new HighlightCostRecordService(
      repository(prisma),
      {
        recordPlatformCost: (input: Sent) => {
          sent.push(input);
          return Promise.resolve({ status, httpStatus: null });
        },
      } as never,
      { get: (setting: { default: number }) => setting.default } as never,
    );
  const charge = (
    jobId: string,
    kind: HighlightChargeKind,
    microUsd: bigint,
    key: string = randomUUID(),
  ) =>
    owner.orm.public.HighlightUsageCharge.create({
      idempotencyKey: key,
      userId: 'user-1',
      jobId,
      kind,
      microUsd,
      policyVersion: 1,
    });
  const speech = (jobId: string, order: number) =>
    cost(jobId, {
      idempotencyKey: `hl-stt:${jobId}:${String(order)}:${randomUUID()}`,
      createdAt: new Date(Date.now() - 7_200_000 + order * 1000),
    });
  const total = (): number => sent.reduce((sum, input) => sum + input.costMicroUsd, 0);
  const rowOf = (id: string) =>
    owner.orm.public.HighlightProviderCost.where({ id })
      .first()
      .then((row) => requireRow(row, 'HighlightProviderCost'));
  /** The default settle age is half an hour: every row here is two hours old. */
  const lapse = () =>
    owner.orm.public.HighlightProviderCost.where((row) => row.id.isNotNull()).updateAndCount({
      platformRecordClaimedUntil: OLD,
    });

  it('sends the costs of a job whose picked-model charge took no money from credit', async () => {
    sent.length = 0;
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    await charge(jobId, 'MODEL', 500_000n);
    const id = await speech(jobId, 0);
    await service(owner).tick();
    expect(total()).toBe(10);
    expect((await rowOf(id)).platformRecordSkip).toBeNull();
  });

  it('takes away only the part credit paid, a charged platform speech call included', async () => {
    sent.length = 0;
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    await charge(jobId, 'ANALYSIS', 12n);
    await charge(jobId, 'MODEL', 3n, `hlx:sp:${randomUUID()}`);
    await charge(jobId, 'MODEL', 900n);
    const first = await speech(jobId, 0);
    const second = await speech(jobId, 1);
    await speech(jobId, 2);
    await service(owner).tick();
    expect(sent.map((input) => input.costMicroUsd)).toEqual([5, 10]);
    expect((await rowOf(first)).platformRecordSkip).toBe('PAID_BY_CREDIT');
    expect((await rowOf(second)).platformRecordedAt).not.toBeNull();
  });

  const everyCharge: [HighlightChargeKind, string | null, boolean][] = [
    ...Object.values(HighlightChargeKind)
      .filter((kind) => kind !== HighlightChargeKind.MODEL)
      .map((kind): [HighlightChargeKind, null, boolean] => [kind, null, true]),
    ...Object.values(HighlightPlatformChargeCategory).map(
      (category): [HighlightChargeKind, string, boolean] => [
        HighlightChargeKind.MODEL,
        highlightPlatformChargeKey(category, randomUUID()),
        true,
      ],
    ),
    [HighlightChargeKind.MODEL, null, false],
  ];

  it.each(everyCharge)('counts a %s charge (%s) once: paid=%s', async (kind, key, paid) => {
    sent.length = 0;
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    await charge(jobId, kind, 10n, key ?? randomUUID());
    await speech(jobId, 0);
    await service(owner).tick();
    expect(total()).toBe(paid ? 0 : 10);
  });

  it('sends a kept row again with the same amount, whatever was charged meanwhile', async () => {
    sent.length = 0;
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    await charge(jobId, 'ANALYSIS', 4n);
    await speech(jobId, 0);
    await service(owner, 'KEEP').tick();
    await charge(jobId, 'ANALYSIS', 4n);
    await lapse();
    await service(owner).tick();
    expect(sent.map((input) => input.costMicroUsd)).toEqual([6, 6]);
  });

  it('gives the credit of a job away once when replicas send its rows at once', async () => {
    sent.length = 0;
    const jobId = await seedJob(owner, { status: 'COMPLETED' });
    await charge(jobId, 'ANALYSIS', 250n);
    for (let index = 0; index < 60; index += 1) await speech(jobId, index);
    await Promise.all(replicas.map((prisma) => service(prisma).tick()));
    expect(total()).toBe(600 - 250);
  });

  it('sends the costs of a paused job once their month has ended', async () => {
    const jobId = await seedJob(owner, { status: 'PAUSED_CREDITS' });
    const now = new Date();
    const lastMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0, 12));
    const old = await cost(jobId, { createdAt: lastMonth });
    await cost(jobId);
    const running = await seedJob(owner, { status: 'RUNNING' });
    await cost(running, { createdAt: lastMonth });
    const claimed = await repository(owner).claim(CLAIM);
    expect(claimed.map((found) => found.id)).toEqual([old]);
  });
});
