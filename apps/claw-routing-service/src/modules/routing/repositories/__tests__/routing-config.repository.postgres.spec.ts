import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OutcomeLabel, RoutingMode } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type CreateReplayCaseData } from '../../types/replay-run.types';
import { ReplayCasesRepository } from '../replay-cases.repository';
import { ReplayRunsRepository } from '../replay-runs.repository';
import { RoutingPoliciesRepository } from '../routing-policies.repository';

describe.skipIf(!specDatabaseUrl)('Replay and policy repositories on PostgreSQL', () => {
  let policies: RoutingPoliciesRepository;
  let runs: ReplayRunsRepository;
  let cases: ReplayCasesRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    policies = new RoutingPoliciesRepository(database.prisma);
    runs = new ReplayRunsRepository(database.prisma);
    cases = new ReplayCasesRepository(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  it('keeps policies, filtered and ordered by priority', async () => {
    const create = (priority: number, isActive: boolean): ReturnType<typeof policies.create> =>
      policies.create({
        name: randomUUID(),
        routingMode: RoutingMode.COST_SAVER,
        priority,
        config: { priority },
        isActive,
      });
    const last = await create(30, true);
    const first = await create(-30, true);
    const off = await create(0, false);
    const own = [last.id, first.id, off.id];
    const mine = (rows: { id: string }[]): string[] =>
      rows.map((row) => row.id).filter((id) => own.includes(id));
    const filters = { routingMode: RoutingMode.COST_SAVER, isActive: true };

    expect(mine(await policies.findAll(filters, 1, 100))).toEqual([first.id, last.id]);
    expect(await policies.findAll(filters, 2, 1)).toHaveLength(1);
    expect(await policies.countAll(filters)).toBe(2);
    expect(await policies.countAll({})).toBe(3);
    expect(mine(await policies.findActivePolicies())).toEqual([first.id, last.id]);
    expect(await policies.findById(off.id)).toMatchObject({ config: { priority: 0 } });

    const renamed = await policies.update(off.id, { name: 'renamed' });
    expect(renamed).toMatchObject({ name: 'renamed', priority: 0, isActive: false });
    expect((await policies.delete(off.id)).id).toBe(off.id);
    await expect(policies.delete(off.id)).rejects.toThrow('RoutingPolicy');
    await expect(policies.update(off.id, { priority: 1 })).rejects.toThrow('RoutingPolicy');
  });

  it('stores a replay run and reviews its cases', async () => {
    const run = await runs.create({
      name: 'weekly',
      filters: { limit: 5, threadId: null },
      totalReplayed: 2,
      changedCount: 1,
      suspiciousCount: 1,
      avgConfOld: 0.5,
      avgConfNew: 0.75,
      avgImprovement: 0.25,
      labelBreakdown: {} as Parameters<ReplayRunsRepository['create']>[0]['labelBreakdown'],
    });
    expect(Number((await runs.findById(run.id))?.avgConfNew)).toBe(0.75);
    expect(await runs.countAll()).toBeGreaterThanOrEqual(1);
    expect(await runs.findAll(1, 1)).toHaveLength(1);

    const entry = (improvementScore: number, isSuspicious: boolean): CreateReplayCaseData => ({
      runId: run.id,
      messagePreview: `case ${String(improvementScore)}`,
      hasOriginalContent: false,
      oldProvider: 'a',
      oldModel: 'a',
      newProvider: 'b',
      newModel: 'b',
      newConfidence: 0.5,
      newCostClass: 'cheap',
      changed: true,
      improvementScore,
      outcomeLabel: OutcomeLabel.UNCERTAIN,
      isSuspicious,
      suspiciousReasons: ['jump'],
    });
    await cases.createMany([entry(0.5, true)]);
    await cases.createMany([entry(-0.5, true), entry(0.1, false)]);

    const all = await cases.findByRunId(run.id);
    expect(all).toHaveLength(3);
    const suspicious = await cases.findSuspiciousByRunId(run.id);
    expect(suspicious.map((row) => Number(row.improvementScore))).toEqual([-0.5, 0.5]);
    const id = suspicious[0]?.id ?? '';
    expect(await cases.review(id, true, 'worse')).toMatchObject({ reviewNotes: 'worse' });
    expect(await cases.findConfirmedRegressionsByRunId(run.id)).toMatchObject([{ id }]);
    expect((await cases.review(id, false, undefined)).reviewNotes).toBeNull();
    expect((await cases.promote(id)).isPromoted).toBe(true);
    expect((await cases.findById(id))?.reviewedAt).toBeInstanceOf(Date);
    await expect(cases.promote('missing')).rejects.toThrow('ReplayCase');
    await expect(cases.review('missing', true, undefined)).rejects.toThrow('ReplayCase');
  });
});
