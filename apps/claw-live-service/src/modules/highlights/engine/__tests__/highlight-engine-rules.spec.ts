import { HighlightStage } from '@claw/shared-types';

import { highlightBackoffMs } from '../utilities/highlight-backoff.utility';
import { toJobRuntime, toPublishDeclarations } from '../utilities/highlight-job-runtime.utility';
import { highlightProgressPercent } from '../utilities/highlight-progress.utility';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';
import { exceedsFailedShare, highlightWavePlan } from '../utilities/highlight-unit.utility';
import { closePrisma, createPrisma, seedJob } from './support/highlight-engine-world';

// The pure rules of architecture 2.3 and 2.4.
const unit = (phase: number, status: string) => ({ phase, status }) as never;

describe('progress', () => {
  const finished = (...stages: HighlightStage[]) =>
    stages.map((stage) => ({ stage, finished: true }));

  it('adds finished weights and the current share, rounded down', () => {
    const percent = highlightProgressPercent({
      previous: 0,
      stages: finished(HighlightStage.PREFLIGHT, HighlightStage.ACQUIRE),
      current: { stage: HighlightStage.SCAN, unitsDone: 1, unitsTotal: 3 },
    });

    expect(percent).toBe(14);
  });

  it('never goes down when a later wave adds units', () => {
    expect(
      highlightProgressPercent({
        previous: 40,
        stages: [],
        current: { stage: HighlightStage.RESEARCH, unitsDone: 1, unitsTotal: 9 },
      }),
    ).toBe(40);
  });

  it('counts the current stage once and reaches exactly 100', () => {
    const all = finished(...Object.values(HighlightStage));

    expect(highlightProgressPercent({ previous: 0, stages: all, current: null })).toBe(100);
    expect(
      highlightProgressPercent({
        previous: 0,
        stages: all,
        current: { stage: HighlightStage.OBSERVE, unitsDone: 0, unitsTotal: 0 },
      }),
    ).toBe(78);
  });
});

describe('backoff', () => {
  it('waits 10, 60 and 300 seconds with up to 20% jitter', () => {
    expect([1, 2, 3, 9].map((attempt) => highlightBackoffMs(attempt, 0))).toEqual([
      10_000, 60_000, 300_000, 300_000,
    ]);
    expect(highlightBackoffMs(1, 1)).toBe(12_000);
    expect(highlightBackoffMs(0, 0)).toBe(10_000);
  });
});

describe('failed share', () => {
  it('allows exactly 10% where gaps are tolerated, none where they are not', () => {
    expect(exceedsFailedShare(HighlightStage.SCAN, 3, 30)).toBe(false);
    expect(exceedsFailedShare(HighlightStage.SCAN, 4, 30)).toBe(true);
    expect(exceedsFailedShare(HighlightStage.CANDIDATES, 1, 100)).toBe(true);
    expect(exceedsFailedShare(HighlightStage.JUDGE, 9, 9)).toBe(false);
  });
});

describe('wave plan', () => {
  it('asks nothing before a unit exists', () => {
    expect(highlightWavePlan([])).toEqual({ openPhase: null, askPhase: null });
  });

  it('asks for the next phase only once every lower unit ended', () => {
    expect(highlightWavePlan([unit(0, 'DONE'), unit(0, 'RUNNING')])).toEqual({
      openPhase: 0,
      askPhase: null,
    });
    expect(highlightWavePlan([unit(0, 'DONE'), unit(0, 'FAILED')])).toEqual({
      openPhase: null,
      askPhase: 1,
    });
  });

  it('asks for a gap before running a higher phase that plan already returned', () => {
    expect(highlightWavePlan([unit(0, 'DONE'), unit(2, 'PENDING')])).toEqual({
      openPhase: 2,
      askPhase: 1,
    });
    expect(highlightWavePlan([unit(0, 'DONE'), unit(1, 'PENDING'), unit(2, 'PENDING')])).toEqual({
      openPhase: 1,
      askPhase: null,
    });
  });
});

describe('job runtime', () => {
  it('keeps only the declarations of publish_defaults', () => {
    expect(
      toPublishDeclarations({ madeForKids: false, paidPromotion: 'yes', visibility: 'PUBLIC' }),
    ).toEqual({
      madeForKids: false,
      paidPromotion: null,
      syntheticMedia: null,
      notifySubscribers: false,
    });
    expect(toPublishDeclarations(null).madeForKids).toBeNull();
  });

  it('reads an invalid research brief as none and orders the picks', async () => {
    const prisma = createPrisma();
    const id = await seedJob(prisma, {
      contextBrief: { topic: '<script>' },
      models: (models: { create: (rows: object[]) => unknown }) =>
        models.create([
          { position: 1, provider: 'p', model: 'second', supportsVision: false },
          { position: 0, provider: 'p', model: 'first', supportsVision: true },
        ]),
    });
    const row = await prisma.orm.public.HighlightJob.where({ id }).include('models').first();

    const job = toJobRuntime(row!);

    expect(job.contextBrief).toBeNull();
    expect(job.picks.map((pick) => pick.model)).toEqual(['first', 'second']);
    await prisma.orm.public.HighlightJob.where({ id }).deleteAndCount();
    await closePrisma(prisma);
  });

  it('refuses a row with a value outside the contract', () => {
    expect(() => toJobRuntime({ outputLanguage: 'xx', models: [] } as never)).toThrow(
      'HIGHLIGHT_ENUM_DRIFT',
    );
  });
});

describe('what the engine may log', () => {
  it('never returns an error message', () => {
    expect(describeSafeError(new TypeError('https://host/token'))).toBe('TypeError');
    expect(describeSafeError('https://host/token')).toBe('string');
  });
});
