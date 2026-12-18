import { vi } from 'vitest';

import { ResearchProbeVerdict } from '../../../../generated/prisma';
import { CatalogProbeRunService } from '../catalog-probe-run.service';
import type { CatalogProbeRunRepository } from '../../repositories/catalog-probe-run.repository';
import type { CatalogSourceRepository } from '../../repositories/catalog-source.repository';
import type { CatalogAuditService } from '../catalog-audit.service';
import type { CatalogProbeService } from '../catalog-probe.service';
import type { CatalogSettingsService } from '../catalog-settings.service';

const LIMITS = { concurrency: 2, pauseMs: 0, maxSources: 500, sourceTimeoutMs: 50 };
const NIGHTLY_OFF = { enabled: false, sources: 50, hourUtc: 3 };

type Run = Record<string, unknown>;

/** The next rows of the fake catalogue, taken out of it: a source probed this run is not due again. */
function takeFrom(queue: { id: string }[], skip: string[], take: number): { id: string }[] {
  const taken = queue.filter((row) => !skip.includes(row.id)).slice(0, take);
  for (const row of taken) {
    queue.splice(queue.indexOf(row), 1);
  }
  return taken;
}

function makeRun(over: Partial<Run> = {}): Run {
  return {
    id: 'run1',
    kind: 'MANUAL',
    status: 'QUEUED',
    scopeCountry: null,
    scopeType: null,
    total: 5,
    done: 0,
    readable: 0,
    failed: 0,
    cancelRequested: false,
    requestedBy: 'admin1',
    leaseToken: null,
    createdAt: new Date('2026-12-18T00:00:00Z'),
    ...over,
  };
}

/** A fake run row that the repository fakes below keep in step, so the loop sees its own progress. */
function build(
  opts: {
    sourcesCount?: number;
    active?: Run | null;
    nightly?: typeof NIGHTLY_OFF;
    probe?: (id: string) => Promise<unknown>;
  } = {},
) {
  const state = { run: opts.active === undefined ? null : opts.active } as { run: Run | null };
  const queue = Array.from({ length: opts.sourcesCount ?? 5 }, (_unused, index) => ({
    id: `s${String(index)}`,
    domain: `s${String(index)}.example.com`,
  }));
  const runs = {
    create: vi.fn((data: Run) => {
      state.run = makeRun({ ...data });
      return Promise.resolve(state.run);
    }),
    findActive: vi.fn(() =>
      Promise.resolve(
        state.run !== null && ['QUEUED', 'RUNNING'].includes(state.run['status'] as string)
          ? state.run
          : null,
      ),
    ),
    findById: vi.fn(() => Promise.resolve(state.run)),
    recent: vi.fn(() => Promise.resolve(state.run === null ? [] : [state.run])),
    claim: vi.fn((_id: string, token: string) => {
      state.run = { ...state.run, status: 'RUNNING', leaseToken: token };
      return Promise.resolve(true);
    }),
    addProgress: vi.fn(
      (_id: string, _token: string, p: { done: number; readable: number; failed: number }) => {
        state.run = {
          ...state.run,
          done: (state.run?.['done'] as number) + p.done,
          readable: (state.run?.['readable'] as number) + p.readable,
          failed: (state.run?.['failed'] as number) + p.failed,
        };
        return Promise.resolve(true);
      },
    ),
    finish: vi.fn((_id: string, _token: string, status: string, lastError: string | null) => {
      state.run = { ...state.run, status, lastError, leaseToken: null };
      return Promise.resolve();
    }),
    release: vi.fn(() => Promise.resolve()),
    requestCancel: vi.fn(() => {
      state.run = { ...state.run, cancelRequested: true };
      return Promise.resolve(state.run);
    }),
    hasNightlyFor: vi.fn(() => Promise.resolve(false)),
  };
  const sources = {
    countProbeable: vi.fn(() => Promise.resolve(queue.length)),
    nextForProbe: vi.fn((_scope: unknown, _before: Date, skip: string[], take: number) =>
      Promise.resolve(takeFrom(queue, skip, take)),
    ),
    recordProbe: vi.fn(() => Promise.resolve({})),
  };
  const probe = {
    probeNow: vi.fn((id: string) =>
      (opts.probe ?? (() => Promise.resolve({ verdict: ResearchProbeVerdict.READ_FEED })))(id),
    ),
  };
  const settings = {
    probeRunLimits: vi.fn(() => LIMITS),
    nightlyProbe: vi.fn(() => opts.nightly ?? NIGHTLY_OFF),
  };
  const audit = { record: vi.fn() };
  const service = new CatalogProbeRunService(
    runs as unknown as CatalogProbeRunRepository,
    sources as unknown as CatalogSourceRepository,
    probe as unknown as CatalogProbeService,
    settings as unknown as CatalogSettingsService,
    audit as unknown as CatalogAuditService,
  );
  return { service, runs, sources, probe, settings, audit, state, queue };
}

describe('CatalogProbeRunService.start', () => {
  it('queues one run bounded by the maxSources setting and audits who started it', async () => {
    const { service, runs, settings, audit } = build({ sourcesCount: 900 });
    settings.probeRunLimits.mockReturnValue({ ...LIMITS, maxSources: 200 });
    const view = await service.start({ country: 'EG' }, 'admin1');
    expect(view.total).toBe(200);
    expect(runs.create).toHaveBeenCalledWith(
      expect.objectContaining({ scopeCountry: 'EG', requestedBy: 'admin1' }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      'research.catalog.probe_run.start',
      'admin1',
      expect.any(String),
      expect.objectContaining({ total: 200 }),
    );
  });

  it('refuses a second run while one is queued or running (409), and an empty scope (400)', async () => {
    const busy = build({ active: makeRun() });
    await expect(busy.service.start({}, 'a')).rejects.toMatchObject({ status: 409 });
    expect(busy.runs.create).not.toHaveBeenCalled();
    const empty = build({ sourcesCount: 0 });
    await expect(empty.service.start({ country: 'ZZ' }, 'a')).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('CatalogProbeRunService.tick (the worker side)', () => {
  it('visits the sources a few at a time, counts readable and failed ones, and finishes COMPLETED', async () => {
    const { service, runs, probe, state } = build({
      active: makeRun({ total: 5 }),
      probe: (id) =>
        Promise.resolve({
          verdict: id === 's1' ? ResearchProbeVerdict.DEAD : ResearchProbeVerdict.READ_FEED,
        }),
    });
    await service.tick();
    expect(probe.probeNow).toHaveBeenCalledTimes(5);
    expect(probe.probeNow).toHaveBeenCalledWith(expect.any(String), 'admin1', false);
    expect(runs.addProgress.mock.calls.map((call) => (call[2] as { done: number }).done)).toEqual([
      2, 2, 1,
    ]);
    expect(state.run).toMatchObject({ status: 'COMPLETED', done: 5, readable: 4, failed: 1 });
  });

  it('never visits more than the run total, even when more sources are due', async () => {
    const { service, probe } = build({ sourcesCount: 50, active: makeRun({ total: 3 }) });
    await service.tick();
    expect(probe.probeNow).toHaveBeenCalledTimes(3);
  });

  it('a site that never answers is cut at its timeout, counted failed, marked probed and never asked again this run', async () => {
    const never = (): Promise<unknown> => new Promise(() => {});
    const { service, sources, state } = build({
      active: makeRun({ total: 2 }),
      sourcesCount: 2,
      probe: never,
    });
    await service.tick();
    expect(sources.recordProbe).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ verdict: ResearchProbeVerdict.DEAD, success: false }),
    );
    expect(state.run).toMatchObject({ status: 'COMPLETED', done: 2, failed: 2 });
    expect(sources.nextForProbe).toHaveBeenCalled();
  });

  it('a site whose probe throws is a failure, not a crash', async () => {
    const { service, state } = build({
      active: makeRun({ total: 2 }),
      sourcesCount: 2,
      probe: () => Promise.reject(new Error('boom')),
    });
    await service.tick();
    expect(state.run).toMatchObject({ status: 'COMPLETED', failed: 2 });
  });

  it('stops after the current batch when cancel was asked, and ends CANCELLED', async () => {
    const { service, state } = build({ active: makeRun({ total: 5, cancelRequested: true }) });
    await service.tick();
    expect(state.run).toMatchObject({ status: 'CANCELLED', done: 0 });
  });

  it('gives the run back on shutdown instead of finishing it', async () => {
    const { service, runs, state } = build({ active: makeRun({ total: 5 }) });
    service.stop();
    await service.tick();
    expect(runs.claim).not.toHaveBeenCalled();
    expect(state.run).toMatchObject({ status: 'QUEUED' });
  });

  it('does nothing when another worker holds the lease', async () => {
    const { service, runs, probe } = build({ active: makeRun() });
    runs.claim.mockResolvedValueOnce(false);
    await service.tick();
    expect(probe.probeNow).not.toHaveBeenCalled();
  });

  it('two ticks at once never run the same run twice', async () => {
    const { service, probe } = build({ active: makeRun({ total: 2 }), sourcesCount: 2 });
    await Promise.all([service.tick(), service.tick()]);
    expect(probe.probeNow).toHaveBeenCalledTimes(2);
  });
});

describe('the nightly probe', () => {
  const AT_THREE = new Date('2026-12-18T03:10:00Z');

  it('is off by default: no run is queued at the nightly hour', async () => {
    const { service, runs } = build();
    await service.tick(AT_THREE);
    expect(runs.create).not.toHaveBeenCalled();
  });

  it('queues one small run at the chosen UTC hour, keyed by the day, when switched on', async () => {
    const { service, runs, state } = build({ nightly: { enabled: true, sources: 3, hourUtc: 3 } });
    await service.tick(AT_THREE);
    expect(runs.create).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'NIGHTLY', dayKey: '2026-12-18', total: 3 }),
    );
    expect(state.run).toMatchObject({ status: 'COMPLETED', done: 3 });
  });

  it('waits for its hour, and does not queue twice for one day or over a running run', async () => {
    const early = build({ nightly: { enabled: true, sources: 3, hourUtc: 3 } });
    await early.service.tick(new Date('2026-12-18T04:00:00Z'));
    expect(early.runs.create).not.toHaveBeenCalled();

    const done = build({ nightly: { enabled: true, sources: 3, hourUtc: 3 } });
    done.runs.hasNightlyFor.mockResolvedValue(true);
    await done.service.tick(AT_THREE);
    expect(done.runs.create).not.toHaveBeenCalled();

    const busy = build({
      nightly: { enabled: true, sources: 3, hourUtc: 3 },
      active: makeRun({ status: 'RUNNING' }),
    });
    await busy.service.tick(AT_THREE);
    expect(busy.runs.create).not.toHaveBeenCalled();
  });

  it('a lost race for the day key is not an error', async () => {
    const { service, runs } = build({ nightly: { enabled: true, sources: 3, hourUtc: 3 } });
    runs.create.mockRejectedValueOnce(new Error('unique constraint'));
    await expect(service.tick(AT_THREE)).resolves.toBeUndefined();
  });
});
