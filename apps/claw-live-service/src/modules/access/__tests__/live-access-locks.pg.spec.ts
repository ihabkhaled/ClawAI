// The three "one at a time" writes of this change on REAL Postgres, from two connection pools (two
// replicas): the per-plan concurrent-session limit, the daily platform budget with its dial cap, and
// the Live policy's stale-save check. An in-memory fake runs transactions one by one, so only a real
// database proves the locks. Skipped unless HIGHLIGHT_PG_SPEC_OWNER_URL names the owner of a
// THROWAWAY database that has the live-service migrations applied (never the app's own database).

import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { all } from '@prisma/orm-postgres/orm-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  HighlightStage,
  LiveCapability,
  LiveMode,
  LiveSessionState,
  LiveSourceKind,
} from '../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { HighlightBudgetBucket } from '../../highlights/models/enums/highlight-budget-bucket.enum';
import { HighlightBudgetOutcome } from '../../highlights/models/enums/highlight-budget-outcome.enum';
import { HighlightPlatformBudgetRepository } from '../../highlights/models/repositories/highlight-platform-budget.repository';
import { LivePolicyAdminRepository } from '../../policy/repositories/live-policy-admin.repository';
import { LiveSessionRepository } from '../../sessions/repositories/live-session.repository';

const OWNER_URL = process.env['HIGHLIGHT_PG_SPEC_OWNER_URL'] ?? '';

let clients: PrismaDatabase[] = [];
const replica = (index: number): never => clients[index % clients.length] as never;
const db = (): PrismaDatabase => clients[0] as PrismaDatabase;

describe.skipIf(OWNER_URL === '')('one-at-a-time writes on real Postgres', () => {
  beforeAll(() => {
    clients = [createPrismaDatabase(OWNER_URL), createPrismaDatabase(OWNER_URL)];
  });

  afterAll(async () => {
    await Promise.all(clients.map((one) => one.close()));
  });

  it('lets 20 concurrent creates open exactly the plan’s 2 sessions', async () => {
    const userId = `qa-lock-${randomUUID()}`;
    const stream = await db().orm.public.LiveStream.create({
      sourceKind: LiveSourceKind.FIXTURE,
      capability: LiveCapability.AUDIO_VISION,
      sourceIdentity: randomUUID(),
      accessScope: 'PUBLIC',
      sourceUrl: 'fixture:live-demo',
    });
    const create = (index: number): Promise<unknown> =>
      new LiveSessionRepository(replica(index)).createWithinLimit(
        {
          userId,
          streamId: stream.id,
          language: 'en',
          mode: LiveMode.AUDIO,
          state: LiveSessionState.ACTIVE,
          policyVersion: 1,
        },
        2,
      );

    const results = await Promise.all(
      Array.from({ length: 20 }, (_unused, index) => create(index)),
    );

    expect(results.filter((one) => one !== null)).toHaveLength(2);
    await expect(
      db()
        .orm.public.LiveViewerSession.where({ userId })
        .aggregate((agg) => ({ total: agg.count() })),
    ).resolves.toEqual({ total: 2 });
  }, 60_000);

  const claim = (
    index: number,
    prefix: string,
    dialMax?: number,
  ): Promise<HighlightBudgetOutcome> =>
    new HighlightPlatformBudgetRepository(replica(index)).claim({
      bucket: HighlightBudgetBucket.FREE,
      freeJob: true,
      capMicroUsd: 100_000n,
      since: new Date(Date.now() - 60_000),
      reservedMicroUsd: 30_000n,
      row: {
        idempotencyKey: `${prefix}${randomUUID()}`,
        jobId: 'qa-lock-job',
        stage: HighlightStage.OBSERVE,
        provider: 'GEMINI',
        model: 'flash',
        units: 0,
      },
      ...(dialMax === undefined ? {} : { dialLimit: { keyPrefix: prefix, max: dialMax } }),
    });

  it('reserves at most the daily cap across 20 concurrent calls', async () => {
    await db().orm.public.HighlightProviderCost.where(all()).deleteAndCount();

    const outcomes = await Promise.all(
      Array.from({ length: 20 }, (_unused, index) => claim(index, 'qa-cap:')),
    );

    expect(outcomes.filter((one) => one === HighlightBudgetOutcome.RESERVED)).toHaveLength(3);
    const sum = await db()
      .orm.public.HighlightProviderCost.where({ freeJob: true })
      .aggregate((agg) => ({ spent: agg.sumBigInt('costMicroUsd') }));
    expect(sum.spent).toBe(90_000n);
  }, 60_000);

  it('dials one request id at most twice across 10 concurrent calls', async () => {
    await db().orm.public.HighlightProviderCost.where(all()).deleteAndCount();

    const outcomes = await Promise.all(
      Array.from({ length: 10 }, (_unused, index) => claim(index, 'pick:qa-dial#', 2)),
    );

    expect(outcomes.filter((one) => one === HighlightBudgetOutcome.RESERVED)).toHaveLength(2);
    expect(outcomes.filter((one) => one === HighlightBudgetOutcome.DIALLED_OUT)).toHaveLength(8);
  }, 60_000);

  it('lets exactly one of six saves from the same base version win', async () => {
    const first = await new LivePolicyAdminRepository(replica(0)).createAndActivate(
      { qa: true },
      null,
      null,
    );
    const base = first?.version ?? 0;

    const saves = await Promise.all(
      Array.from({ length: 6 }, (_unused, index) =>
        new LivePolicyAdminRepository(replica(index)).createAndActivate(
          { qa: index },
          null,
          null,
          base,
        ),
      ),
    );

    expect(saves.filter((one) => one !== null)).toHaveLength(1);
  }, 60_000);
});
