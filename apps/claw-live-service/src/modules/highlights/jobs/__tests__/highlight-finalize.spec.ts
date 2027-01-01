import { HighlightStage } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightFinalizeRepository } from '../repositories/highlight-finalize.repository';
import { HighlightFinalizeStageService } from '../services/highlight-finalize-stage.service';
import type { HighlightFinalizeClip } from '../types/highlight-finalize.types';
import { planHighlightFinalize } from '../utilities/highlight-finalize.utility';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function clip(
  id: string,
  rank: number,
  status: string,
  renditions: string[] = [],
): HighlightFinalizeClip {
  return {
    id,
    rank,
    status,
    errorCode: null,
    renditions: renditions.map((rendition) => ({ status: rendition })),
  } as HighlightFinalizeClip;
}

describe('planHighlightFinalize', () => {
  it('calls a clip ready only when one of its renditions is', () => {
    const plan = planHighlightFinalize([
      clip('a', 1, 'RENDERING', ['READY', 'FAILED']),
      clip('b', 2, 'READY', ['FAILED']),
      clip('c', 3, 'PENDING'),
    ]);
    expect(plan.statusChanges).toEqual([
      { id: 'a', status: 'READY', errorCode: null },
      { id: 'b', status: 'FAILED', errorCode: 'HIGHLIGHT_RENDER_FAILED' },
      { id: 'c', status: 'FAILED', errorCode: 'HIGHLIGHT_RENDER_FAILED' },
    ]);
  });

  it('puts ready clips first by moving existing ranks, keeping selection order', () => {
    const plan = planHighlightFinalize([
      clip('failed', 1, 'FAILED'),
      clip('removed', 2, 'DELETED', ['READY']),
      clip('second', 4, 'READY', ['READY']),
      clip('first', 3, 'READY', ['READY']),
    ]);
    expect(plan.rankChanges).toEqual(
      expect.arrayContaining([
        { id: 'first', rank: 1 },
        { id: 'second', rank: 2 },
        { id: 'failed', rank: 3 },
        { id: 'removed', rank: 4 },
      ]),
    );
    // A removed clip is never brought back.
    expect(plan.statusChanges).toEqual([]);
  });

  it('changes nothing when every clip is ready and in order, and nothing for no clips', () => {
    const done = [clip('a', 1, 'READY', ['READY']), clip('b', 2, 'READY', ['READY'])];
    expect(planHighlightFinalize(done)).toEqual({ statusChanges: [], rankChanges: [] });
    expect(planHighlightFinalize([])).toEqual({ statusChanges: [], rankChanges: [] });
  });
});

describe('HighlightFinalizeRepository.applyRanks', () => {
  it('parks the moved clips first, so the unique (job, rank) never collides', async () => {
    const written: [string, number][] = [];
    const tx = {
      highlightClip: {
        update: vi.fn(async (args: { where: { id: string }; data: { rank: number } }) => {
          written.push([args.where.id, args.data.rank]);
          return { id: args.where.id };
        }),
      },
    };
    await new HighlightFinalizeRepository().applyRanks(prismaDouble(tx), [
      { id: 'a', rank: 2 },
      { id: 'b', rank: 1 },
    ]);
    expect(written).toEqual([
      ['a', -1_000_000],
      ['b', -1_000_001],
      ['a', 2],
      ['b', 1],
    ]);
  });
});

describe('HighlightFinalizeStageService', () => {
  function build() {
    const repository = {
      listClips: vi.fn().mockResolvedValue([clip('a', 1, 'RENDERING', ['READY'])]),
      failUnfinishedRenditions: vi.fn(),
      applyStatuses: vi.fn(),
      applyRanks: vi.fn(),
    };
    const registry = { register: vi.fn(), missingStages: vi.fn() };
    const stage = new HighlightFinalizeStageService(repository as never, registry);
    return { repository, registry, stage };
  }
  const ctx = { job: { id: 'job1' } } as never;
  const done = { kind: HighlightUnitOutcomeKind.DONE, result: {} } as const;

  it('registers itself as FINALIZE with one required unit, and boots without a registry', async () => {
    const { stage, registry } = build();
    stage.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(stage);
    expect(stage.stage).toBe(HighlightStage.FINALIZE);
    expect(stage.optional).toBe(false);
    expect(stage.isApplicable()).toBe(true);
    expect(stage.concurrency()).toBe(1);
    await expect(stage.plan()).resolves.toEqual([{ unitKey: 'main', phase: 0 }]);
    await expect(stage.runUnit()).resolves.toEqual(done);
    expect(() => new HighlightFinalizeStageService({} as never).onModuleInit()).not.toThrow();
  });

  it('settles the clips inside the transaction it is given, and never ends the job', async () => {
    const { stage, repository } = build();
    const jobTable = { update: vi.fn(), updateMany: vi.fn() };
    const tx = prismaDouble({ highlightJob: jobTable });
    await stage.persist(tx, ctx, {} as never, done);
    expect(repository.applyStatuses).toHaveBeenCalledWith(tx, [
      { id: 'a', status: 'READY', errorCode: null },
    ]);
    expect(repository.failUnfinishedRenditions).toHaveBeenCalledWith(
      tx,
      'job1',
      'HIGHLIGHT_RENDER_FAILED',
    );
    // The engine ends the job from the clip statuses.
    expect(jobTable.update).not.toHaveBeenCalled();
    expect(jobTable.updateMany).not.toHaveBeenCalled();
  });

  it('writes nothing for any other outcome', async () => {
    const { stage, repository } = build();
    await stage.persist({} as never, ctx, {} as never, {
      kind: HighlightUnitOutcomeKind.RETRY,
      errorCode: 'HIGHLIGHT_STAGE_FAILED' as never,
    });
    expect(repository.listClips).not.toHaveBeenCalled();
  });
});
