import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RoutingMode } from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type CreateDecisionData } from '../../types/routing.types';
import { RoutingDecisionsRepository } from '../routing-decisions.repository';

describe.skipIf(!specDatabaseUrl)('RoutingDecisionsRepository on PostgreSQL', () => {
  let repository: RoutingDecisionsRepository;
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    repository = new RoutingDecisionsRepository(prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const decide = (
    threadId: string,
    over: Partial<CreateDecisionData> = {},
  ): ReturnType<RoutingDecisionsRepository['create']> =>
    repository.create({
      threadId,
      selectedProvider: 'GEMINI',
      selectedModel: 'flash',
      routingMode: RoutingMode.AUTO,
      reasonTags: ['fast'],
      ...over,
    });
  const later = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
  const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

  it('stores decimals, lists and JSON, with a null confidence when none was given', async () => {
    const threadId = randomUUID();
    const scored = await decide(threadId, {
      confidence: 0.75,
      latencyScore: 0.5,
      routeRoadmap: { steps: ['a'] },
    });
    const unscored = await decide(threadId);

    const read = await repository.findById(scored.id);
    expect(Number(read?.confidence)).toBe(0.75);
    expect(Number(read?.latencyScore)).toBe(0.5);
    expect(read).toMatchObject({ reasonTags: ['fast'], routeRoadmap: { steps: ['a'] } });
    expect((await repository.findById(unscored.id))?.confidence).toBeNull();
    expect(await repository.findById('missing')).toBeNull();
  });

  it('patches the shadow analyses of one message only', async () => {
    const messageId = randomUUID();
    const first = await decide(randomUUID(), { messageId });
    await later();
    const second = await decide(randomUUID(), { messageId });
    const other = await decide(randomUUID(), { messageId: randomUUID() });

    await repository.updateSemanticAnalysisByMessageId(messageId, { domain: 'legal' });
    await repository.updateAiRoutePlanByMessageId(messageId, { plan: ['x'] });

    expect(await repository.findById(first.id)).toMatchObject({
      semanticAnalysis: { domain: 'legal' },
      aiRoutePlan: { plan: ['x'] },
    });
    expect((await repository.findById(other.id))?.semanticAnalysis).toBeNull();
    expect((await repository.findFirstByMessageId(messageId))?.id).toBe(second.id);
    expect(await repository.findFirstByMessageId(randomUUID())).toBeNull();
  });

  it('pages a thread newest first and filters the recent ones', async () => {
    const threadId = randomUUID();
    const older = await decide(threadId);
    await later();
    const newer = await decide(threadId, { routingMode: RoutingMode.LOCAL_ONLY });
    await decide(randomUUID());

    expect(ids(await repository.findByThreadId(threadId, 1, 1))).toEqual([newer.id]);
    expect(ids(await repository.findByThreadId(threadId, 2, 1))).toEqual([older.id]);
    expect(await repository.countByThreadId(threadId)).toBe(2);
    expect(ids(await repository.findRecent({ threadId }))).toEqual([newer.id, older.id]);
    expect(ids(await repository.findRecent({ threadId, limit: 1 }))).toEqual([newer.id]);
    expect(
      ids(await repository.findRecent({ threadId, routingMode: RoutingMode.LOCAL_ONLY })),
    ).toEqual([newer.id]);
    expect(ids(await repository.findRecent({ threadId, routingMode: 'NOPE' }))).toHaveLength(2);
    const window = {
      threadId,
      startDate: newer.createdAt.toISOString(),
      endDate: newer.createdAt.toISOString(),
    };
    expect(ids(await repository.findRecent(window))).toEqual([newer.id]);
    expect(ids(await repository.findInWindow(1))).toEqual(
      expect.arrayContaining([older.id, newer.id]),
    );
  });

  it('returns a decision with its outcome', async () => {
    const threadId = randomUUID();
    const decision = await decide(threadId);
    await prisma.orm.public.RoutingOutcomeRecord.create({
      routingDecisionId: decision.id,
      threadId,
      finalExecutionProvider: 'GEMINI',
      finalExecutionModel: 'flash',
      executionStatus: 'SUCCEEDED',
      executionSuccess: true,
    });

    const found = await repository.findByIdWithOutcome(decision.id);
    const [recent] = await repository.findRecentWithOutcomes({ threadId });

    expect(found?.outcomes).toMatchObject([{ finalExecutionModel: 'flash' }]);
    expect(recent?.outcomes).toMatchObject([{ executionSuccess: true }]);
    expect(await repository.findByIdWithOutcome('missing')).toBeNull();
  });

  it('counts the decisions that fell back, per provider, newest first', async () => {
    const provider = randomUUID();
    const before = await repository.getRecoveryStats(1);
    const fallback = { selectedProvider: provider, fallbackProvider: 'OPENAI' };
    await decide(randomUUID(), { selectedProvider: provider });
    await decide(randomUUID(), fallback);
    const last = await decide(randomUUID(), { ...fallback, fallbackModel: 'mini' });
    await prisma.orm.public.RoutingDecision.where({ id: last.id }).updateFirst({
      createdAt: new Date('2100-01-01'),
    });

    const stats = await repository.getRecoveryStats(1);

    expect(stats.total).toBeGreaterThanOrEqual(before.total + 3);
    expect(stats.withFallback).toBeGreaterThanOrEqual(before.withFallback + 2);
    expect(stats.providerCounts).toContainEqual({
      selectedProvider: provider,
      _count: { selectedProvider: 2 },
    });
    expect(stats.recent).toEqual([
      {
        id: last.id,
        createdAt: new Date('2100-01-01'),
        selectedProvider: provider,
        selectedModel: 'flash',
        fallbackProvider: 'OPENAI',
        fallbackModel: 'mini',
        routingMode: RoutingMode.AUTO,
      },
    ]);
  });
});
