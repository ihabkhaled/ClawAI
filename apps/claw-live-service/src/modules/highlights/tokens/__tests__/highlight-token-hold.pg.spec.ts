import {
  openPgDatabase,
  type PgDatabase,
  runStatement,
} from '../../__tests__/support/highlight-pg.helper';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { HighlightTokenHoldState } from '../../../../generated/prisma';
import { seedJob } from '../../engine/__tests__/support/highlight-engine-world';
import { HighlightTokenReserveKind } from '../../contracts/enums/highlight-token-reserve-kind.enum';
import { HighlightTokenMeterManager } from '../managers/highlight-token-meter.manager';
import { HighlightTokenHoldRepository } from '../repositories/highlight-token-hold.repository';
import { FakeAuthWindows } from './support/highlight-token-hold.memory';

// ADR-257 on REAL Postgres: the migration's table and checks, and the repository's conditional
// transitions under real concurrency. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of
// a THROWAWAY database that has the live-service migrations applied (never the app's own database).
const OWNER_URL =
  process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'] ?? '';

let prisma: PgDatabase;
let repository: HighlightTokenHoldRepository;
let jobId: string;

const fields = (suffix: string) => ({
  userId: 'user-1',
  holdKey: `hlm:${jobId}:${suffix}`,
  requestId: `hlm:${jobId}:${suffix}`,
  generation: 0,
  estimatedTokens: 1_000,
});

describe.skipIf(OWNER_URL === '')('token holds on real Postgres', () => {
  beforeAll(() => {
    prisma = openPgDatabase(OWNER_URL);
    repository = new HighlightTokenHoldRepository(prisma as never);
  });

  afterAll(async () => {
    await prisma.close();
  });

  beforeEach(async () => {
    jobId = await seedJob(prisma, {
      userId: 'user-1',
      planSlug: 'free',
      idempotencyKey: randomUUID(),
    });
  });

  it('keeps one row per attempt: a second holder of the same key is refused by the database', async () => {
    await repository.create({ jobId, ...fields('a') });
    await expect(repository.create({ jobId, ...fields('a') })).rejects.toThrow();
  });

  it('moves a hold through its states once each, however many holders race for the move', async () => {
    const row = await repository.create({ jobId, ...fields('b') });
    expect(await repository.markOpen(row.id, 1_000)).toBe(true);
    expect(await repository.markOpen(row.id, 1_000)).toBe(false);
    const claims = await Promise.all(
      [1, 2, 3, 4, 5].map(() => repository.claimSettling(row.id, 10, 5)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
    await repository.markSettled(row.id);
    expect((await repository.findByKey(row.holdKey))?.state).toBe(HighlightTokenHoldState.SETTLED);
    // A closed hold cannot be released or reopened.
    expect(await repository.claimRelease(row.id)).toBeNull();
    expect(await repository.reopen(row.id, { generation: 1, estimatedTokens: 5 })).toBe(false);
  });

  it('tells a confirmed hold from an unconfirmed one when it is released, and only once', async () => {
    const pending = await repository.create({ jobId, ...fields('c') });
    const open = await repository.create({ jobId, ...fields('d') });
    await repository.markOpen(open.id, 1_000);
    expect(await repository.claimRelease(pending.id)).toBe(HighlightTokenHoldState.PENDING);
    expect(await repository.claimRelease(open.id)).toBe(HighlightTokenHoldState.OPEN);
    expect(await repository.claimRelease(open.id)).toBeNull();
    expect(await repository.reopen(open.id, { generation: 2, estimatedTokens: 7 })).toBe(true);
  });

  it('refuses a settled row that names no usage (the table’s check)', async () => {
    const row = await repository.create({ jobId, ...fields('e') });
    await expect(
      runStatement(
        prisma,
        `UPDATE highlight_token_holds SET state = 'SETTLED' WHERE id = '${row.id}'`,
      ),
    ).rejects.toThrow();
    await expect(
      runStatement(
        prisma,
        `UPDATE highlight_token_holds SET estimated_tokens = -1 WHERE id = '${row.id}'`,
      ),
    ).rejects.toThrow();
  });

  it('survives the job: deleting the job leaves the hold to be given back', async () => {
    const row = await repository.create({ jobId, ...fields('f') });
    await repository.markOpen(row.id, 1_000);
    await prisma.orm.public.HighlightJob.where({ id: jobId }).deleteFirst();
    expect(await repository.jobGeneration(jobId)).toBeNull();
    const [unended] = await repository.findUnended(new Date(Date.now() + 60_000), 500);
    expect(unended).toBeDefined();
    expect((await repository.liveJobs([jobId])).has(jobId)).toBe(false);
  });

  it('runs the whole manager: hold, replay refused, settle once, give back after a delete', async () => {
    const auth = new FakeAuthWindows();
    const meter = new HighlightTokenMeterManager(repository, auth.asClient());
    const input = {
      jobId,
      userId: 'user-1',
      holdKey: `k:${jobId}`,
      requestId: `k:${jobId}`,
      estimatedTokens: 4_000,
    };

    const held = await meter.reserve(input);
    expect(held.kind).toBe(HighlightTokenReserveKind.HELD);
    await expect(meter.reserve(input)).rejects.toThrow('HIGHLIGHT_INVALID_STATE');
    if (held.kind !== HighlightTokenReserveKind.HELD) return;
    await meter.settle(held.hold, {
      inputTokens: 100,
      outputTokens: 50,
      provider: 'p',
      model: 'm',
    });
    await meter.settle(held.hold, {
      inputTokens: 100,
      outputTokens: 50,
      provider: 'p',
      model: 'm',
    });
    expect(auth.used).toBe(150);

    const second = await meter.reserve({
      ...input,
      holdKey: `k2:${jobId}`,
      requestId: `k2:${jobId}`,
    });
    expect(second.kind).toBe(HighlightTokenReserveKind.HELD);
    expect(auth.used).toBe(4_150);
    expect(await meter.releaseForJob(jobId)).toBe(1);
    expect(auth.used).toBe(150);
  });
});
