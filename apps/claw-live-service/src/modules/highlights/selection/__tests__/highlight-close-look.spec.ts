// The close look (ADR-237 amendment, 2026-12-13): after the shortlist is merged each candidate gets its own
// small contact sheet, 8 frames from its start to its end, cut from the source by the guarded media tool.
// The tool is a fake that records what it was asked; the real ffmpeg arguments are proven in the media
// specs, and the sheet reaching the judges in highlight-judge-stage.spec.ts.
import { HighlightBoundaryQuality, HighlightCategory, HighlightStage } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightJsonValue } from '../../contracts/types/highlight-json.types';
import type { HighlightSheetRequest } from '../../contracts/types/highlight-media.types';
import type { HighlightUnitTally, WorkUnit } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_FILE_NAME_PATTERN } from '../../media/constants/highlight-media.constants';
import {
  assertHighlightLayout,
  highlightSheetCount,
} from '../../media/utilities/highlight-media-check.utility';
import {
  HIGHLIGHT_LOOK_FRAMES,
  HIGHLIGHT_LOOK_MAX_BYTES,
  HIGHLIGHT_LOOK_UNIT_CANDIDATES,
} from '../constants/highlight-close-look.constants';
import { HighlightCandidateLookManager } from '../managers/highlight-candidate-look.manager';
import { HighlightCandidatesStageService } from '../services/highlight-candidates-stage.service';
import { highlightCandidateKey } from '../utilities/highlight-candidate-merge.utility';
import {
  highlightLookDirectoryName,
  highlightLookLayout,
  planHighlightLookUnits,
} from '../utilities/highlight-look-plan.utility';
import { contextOf } from './support/highlight-selection-fixtures';

const keys = (count: number): string[] =>
  Array.from({ length: count }, (_unused, index) => highlightCandidateKey(index));

describe('the close look plan', () => {
  it('makes one unit for each run of 8 candidates, in phase 2, covering every candidate once', () => {
    const units = planHighlightLookUnits(keys(150));
    expect(units).toHaveLength(Math.ceil(150 / HIGHLIGHT_LOOK_UNIT_CANDIDATES));
    expect(units.map((unit) => unit.phase)).toEqual(units.map(() => 2));
    const planned = units.flatMap(
      (unit) => (unit.input as { candidateKeys: string[] }).candidateKeys,
    );
    expect([...planned].sort()).toEqual(keys(150).sort());
    expect(new Set(units.map((unit) => unit.unitKey)).size).toBe(units.length);
    for (const unit of units) {
      expect((unit.input as { candidateKeys: string[] }).candidateKeys.length).toBeLessThanOrEqual(
        8,
      );
    }
  });

  it('plans the same units again for a resumed job, and none for no candidate', () => {
    expect(planHighlightLookUnits([...keys(20)].reverse())).toEqual(
      planHighlightLookUnits(keys(20)),
    );
    expect(planHighlightLookUnits([])).toEqual([]);
  });

  it('names a candidate folder the work area accepts, up to the largest shortlist', () => {
    for (const key of [
      highlightCandidateKey(0),
      highlightCandidateKey(149),
      highlightCandidateKey(299),
    ]) {
      expect(HIGHLIGHT_FILE_NAME_PATTERN.test(highlightLookDirectoryName(key))).toBe(true);
    }
  });

  it.each([15_000, 20_000, 30_000, 60_000, 120_000, 180_000])(
    'lays out %i ms as 8 frames in exactly one sheet the sheet tool accepts',
    (lengthMs) => {
      const span = { startMs: 40_000, endMs: 40_000 + lengthMs };
      for (const cell of [
        { width: 320, height: 180 },
        { width: 224, height: 126 },
      ]) {
        const layout = highlightLookLayout(span, cell);
        expect(() => assertHighlightLayout(layout, lengthMs)).not.toThrow();
        expect(layout.columns * layout.rows).toBe(HIGHLIGHT_LOOK_FRAMES);
        expect(highlightSheetCount(layout, lengthMs)).toBe(1);
        expect((layout.fps * lengthMs) / 1_000).toBeCloseTo(HIGHLIGHT_LOOK_FRAMES, 5);
      }
    },
  );
});

type Row = { candidateKey: string; startMs: number; endMs: number };

function lookWorld(
  options: {
    rows?: Row[];
    hasSource?: boolean;
    bytesFor?: (request: HighlightSheetRequest) => number;
    fail?: (request: HighlightSheetRequest) => boolean;
  } = {},
) {
  const rows =
    options.rows ??
    keys(3).map((candidateKey, index) => ({
      candidateKey,
      startMs: 100_000 * index,
      endMs: 100_000 * index + 30_000,
    }));
  const calls: HighlightSheetRequest[] = [];
  let lastBytes = 0;
  const tool = {
    extractSheets: vi.fn(async (request: HighlightSheetRequest) => {
      calls.push(request);
      if (options.fail?.(request) === true) throw new Error('ffmpeg failed');
      lastBytes = options.bytesFor?.(request) ?? 80 * 1024;
      return [
        {
          index: 0,
          startMs: request.startMs,
          endMs: request.endMs,
          path: `${request.outputDirectory}/sheet-00000.jpg`,
        },
      ];
    }),
  };
  const registered: Record<string, unknown>[] = [];
  const workspace = {
    jobDirectory: vi.fn(async () => '/data/work/job-1'),
    workFilePath: (jobId: string, name: string) => `/data/work/${jobId}/${name}`,
    findAsset: vi.fn(async () =>
      options.hasSource === false ? null : { relativePath: 'work/job-1/source.mp4' },
    ),
    openAsset: vi.fn(async () => '/data/work/job-1/source.mp4'),
    describeFile: vi.fn(async () => ({ bytes: BigInt(lastBytes), sha256: 'a'.repeat(64) })),
    registerAsset: vi.fn(async (_tx: unknown, asset: Record<string, unknown>) => {
      registered.push(asset);
    }),
  };
  const repository = { listCandidates: async () => rows };
  const ports = { tool, workspace, hasLook: () => true };
  const manager = new HighlightCandidateLookManager(repository as never, ports as never);
  return { manager, tool, workspace, calls, registered, ports, rows };
}

const unitOf = (candidateKeys: string[]): WorkUnit => ({
  id: 'unit',
  stage: HighlightStage.CANDIDATES,
  unitKey: 'look:0',
  phase: 2,
  attempts: 1,
  input: { candidateKeys },
});

const generationSeven = { ...contextOf(), lease: { jobId: 'job-1', generation: 7, owner: 'spec' } };

describe('cutting the close looks', () => {
  it('cuts one sheet for each candidate from the source, inside the job work folder', async () => {
    const { manager, calls, workspace } = lookWorld();
    const outcome = await manager.run(
      generationSeven,
      unitOf(keys(3)),
      new AbortController().signal,
    );

    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect(calls).toHaveLength(3);
    expect(calls.map((call) => call.outputDirectory)).toEqual([
      '/data/work/job-1/look-c01',
      '/data/work/job-1/look-c02',
      '/data/work/job-1/look-c03',
    ]);
    for (const [index, call] of calls.entries()) {
      // The candidate's own seconds, from the SOURCE asset, under the unit's lease generation.
      expect(call).toMatchObject({
        sourcePath: '/data/work/job-1/source.mp4',
        startMs: 100_000 * index,
        endMs: 100_000 * index + 30_000,
        generation: 7,
        columns: 4,
        rows: 2,
        cellWidth: 320,
        cellHeight: 180,
      });
    }
    expect(workspace.findAsset).toHaveBeenCalledWith('job-1', HighlightAssetKind.SOURCE);
    const result = (outcome as unknown as { result: { looks: Record<string, unknown>[] } }).result;
    expect(result.looks.map((look) => look['relativePath'])).toEqual([
      'work/job-1/look-c01/sheet-00000.jpg',
      'work/job-1/look-c02/sheet-00000.jpg',
      'work/job-1/look-c03/sheet-00000.jpg',
    ]);
    expect(result.looks[0]).toMatchObject({
      candidateKey: 'c01',
      frames: 8,
      startMs: 0,
      endMs: 30_000,
      bytes: String(80 * 1024),
    });
    expect((outcome as { degraded?: boolean }).degraded).toBe(false);
  });

  it('records each sheet as a FRAMES asset made by CANDIDATES, in the unit transaction', async () => {
    const { manager, registered } = lookWorld();
    const outcome = await manager.run(
      generationSeven,
      unitOf(keys(2)),
      new AbortController().signal,
    );
    await manager.persist({} as never, generationSeven, (outcome as { result: unknown }).result);
    expect(registered).toHaveLength(2);
    expect(registered[0]).toMatchObject({
      jobId: 'job-1',
      kind: HighlightAssetKind.FRAMES,
      relativePath: 'work/job-1/look-c01/sheet-00000.jpg',
      producerStage: HighlightStage.CANDIDATES,
      expiresAt: null,
    });
  });

  it('asks again at a smaller cell size when a busy picture makes the sheet too large', async () => {
    const { manager, calls } = lookWorld({
      bytesFor: (request) => (request.cellWidth === 320 ? HIGHLIGHT_LOOK_MAX_BYTES + 1 : 90 * 1024),
    });
    const outcome = await manager.run(
      generationSeven,
      unitOf(keys(1)),
      new AbortController().signal,
    );
    expect(calls.map((call) => call.cellWidth)).toEqual([320, 224]);
    const result = (outcome as unknown as { result: { looks: { bytes: string }[] } }).result;
    expect(result.looks).toHaveLength(1);
    expect(Number(result.looks[0]?.bytes)).toBeLessThanOrEqual(HIGHLIGHT_LOOK_MAX_BYTES);
  });

  it('judges a candidate with no sheet when none could be cut, and the unit still ends DONE', async () => {
    const { manager, calls } = lookWorld({
      fail: (request) => request.startMs === 100_000,
      bytesFor: (request) => (request.startMs === 200_000 ? HIGHLIGHT_LOOK_MAX_BYTES + 1 : 1_000),
    });
    const outcome = await manager.run(
      generationSeven,
      unitOf(keys(3)),
      new AbortController().signal,
    );
    expect(outcome.kind).toBe(HighlightUnitOutcomeKind.DONE);
    expect((outcome as { degraded?: boolean }).degraded).toBe(true);
    const result = (outcome as unknown as { result: { looks: { candidateKey: string }[] } }).result;
    // c01 cut; c02 failed; c03 stayed too large at both sizes.
    expect(result.looks.map((look) => look.candidateKey)).toEqual(['c01']);
    expect(calls.filter((call) => call.startMs === 200_000)).toHaveLength(2);
  });

  it('cuts nothing and still ends DONE when the source is gone', async () => {
    const { manager, tool } = lookWorld({ hasSource: false });
    const outcome = await manager.run(
      generationSeven,
      unitOf(keys(3)),
      new AbortController().signal,
    );
    expect(tool.extractSheets).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      kind: HighlightUnitOutcomeKind.DONE,
      result: { looks: [] },
      degraded: true,
    });
  });

  it('does not swallow a lease that ended or a cancel', async () => {
    const abort = new AbortController();
    const { manager, tool } = lookWorld();
    tool.extractSheets.mockImplementation(async () => {
      abort.abort();
      throw new Error('aborted');
    });
    await expect(manager.run(generationSeven, unitOf(keys(2)), abort.signal)).rejects.toThrow();
    expect(tool.extractSheets).toHaveBeenCalledTimes(1);
  });
});

function proposal(index: number): HighlightJsonValue {
  return {
    startMs: index * 90_000,
    endMs: index * 90_000 + 30_000,
    payoffMs: index * 90_000 + 15_000,
    score: 80,
    category: HighlightCategory.FUNNY,
    reason: '',
    boundary: HighlightBoundaryQuality.SOFT,
    midSpeech: false,
    evidence: [],
  };
}

describe('the CANDIDATES stage with the close look', () => {
  const merged = (count: number): HighlightUnitTally[] => [
    {
      unitKey: 'window:0',
      phase: 0,
      failed: false,
      result: { proposals: [] },
    },
    {
      unitKey: 'merge',
      phase: 1,
      failed: false,
      result: { candidates: Array.from({ length: count }, (_unused, index) => proposal(index)) },
    },
  ];
  const stage = (hasLook = true) => {
    const candidates = { merge: vi.fn(), window: vi.fn(), persistMerge: vi.fn() };
    const looks = { run: vi.fn(), persist: vi.fn() };
    const service = new HighlightCandidatesStageService(
      candidates as never,
      looks as never,
      { hasLook: () => hasLook } as never,
    );
    return { service, candidates, looks };
  };
  const seeing = contextOf();
  const reading = contextOf({
    picks: [0, 1, 2].map((position) => ({
      position,
      provider: 'p',
      model: `m${String(position)}`,
      supportsVision: false,
    })),
  });

  it('plans the looks in phase 2 from the merged shortlist when a pick sees images', async () => {
    const { service } = stage();
    const units = await service.planPhase(seeing, 2, merged(20));
    expect(units.map((unit) => unit.unitKey)).toEqual(['look:0', 'look:1', 'look:2']);
    const planned = units.flatMap(
      (unit) => (unit.input as { candidateKeys: string[] }).candidateKeys,
    );
    expect(planned).toEqual(keys(20));
  });

  it('plans nothing when no pick sees images: those jobs run as before', async () => {
    const { service } = stage();
    expect(await service.planPhase(reading, 2, merged(20))).toEqual([]);
    expect(service.concurrency(reading)).toBe(4);
  });

  it('plans nothing when the media tool is not there, and still plans the merge in phase 1', async () => {
    const { service } = stage(false);
    expect(await service.planPhase(seeing, 2, merged(20))).toEqual([]);
    expect(await service.planPhase(seeing, 1, [])).toEqual([{ unitKey: 'merge', phase: 1 }]);
    expect(await service.planPhase(seeing, 3, merged(20))).toEqual([]);
  });

  it('plans nothing when the merge result cannot be read', async () => {
    const { service } = stage();
    expect(await service.planPhase(seeing, 2, [])).toEqual([]);
  });

  it('runs a look unit in the look manager, a window in the window manager, and persists each its own way', async () => {
    const { service, candidates, looks } = stage();
    const signal = new AbortController().signal;
    await service.runUnit(seeing, unitOf(['c01']), signal);
    await service.runUnit(seeing, { ...unitOf(['c01']), unitKey: 'window:2' }, signal);
    await service.runUnit(seeing, { ...unitOf(['c01']), unitKey: 'merge' }, signal);
    expect(looks.run).toHaveBeenCalledTimes(1);
    expect(candidates.window).toHaveBeenCalledTimes(1);
    expect(candidates.merge).toHaveBeenCalledTimes(1);

    const done = { kind: HighlightUnitOutcomeKind.DONE, result: { looks: [] } } as never;
    await service.persist({} as never, seeing, unitOf(['c01']), done);
    await service.persist({} as never, seeing, { ...unitOf([]), unitKey: 'merge' }, done);
    expect(looks.persist).toHaveBeenCalledTimes(1);
    expect(candidates.persistMerge).toHaveBeenCalledTimes(1);
  });

  it('cuts the looks two at a time on a seeing job: each is a decode of the source', () => {
    const { service } = stage();
    expect(service.concurrency(seeing)).toBe(2);
  });
});
