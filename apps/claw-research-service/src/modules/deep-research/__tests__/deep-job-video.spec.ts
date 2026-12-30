/**
 * The video option of a job: one transcript read per slice on the option's own price line, charged only when the video
 * gave words. The charge ledger, the reads and the stores are stand-ins. Every price is made up.
 */
import { DeepResearchPriceLineKey as Key } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchModule } from '../deep-research.module';
import { DeepJobHoldResult } from '../enums/deep-job-hold-result.enum';
import { DeepJobStep } from '../enums/deep-job-step.enum';
import { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import { DeepJobVideoManager } from '../managers/deep-job-video.manager';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { optionWorkOf } from '../utilities/deep-option-work.utility';
import { makeHarness, makeJob } from './deep-research-harness';

const CAP = { key: Key.AUDIOVISUAL_VIDEO, maxCostMicroUsd: 3_000, plannedUnits: 2 };
const FIRST = 'https://youtu.be/aaaaaaaaaaa';
const SECOND = 'https://youtu.be/bbbbbbbbbbb';
const WORDS = {
  platform: 'youtube',
  canonicalUrl: FIRST,
  kind: 'video',
  warnings: [],
  title: 'A talk',
  transcript: [{ text: 'glass is collected weekly' }],
  comments: [],
};

type Setup = {
  urls?: string[];
  answer?: () => Promise<unknown>;
  hold?: DeepJobHoldResult;
  applies?: boolean;
  optionCaps?: unknown;
  used?: bigint;
};

function build(setup: Setup = {}) {
  const {
    urls = [FIRST, SECOND],
    answer = async () => ({ record: WORDS, costMicroUsd: 700 }),
    hold = DeepJobHoldResult.HELD,
    applies = true,
    optionCaps = [CAP],
    used = 0n,
  } = setup;
  let job = makeJob({ optionCaps: optionCaps as never, pricePolicyVersion: 2 });
  const ledger = {
    appliesTo: () => applies,
    open: vi.fn(async () => hold),
    settle: vi.fn(async () => {}),
    release: vi.fn(async () => {}),
    unknown: vi.fn(async () => {}),
  };
  const checkpoints: Array<Record<string, unknown>> = [];
  const jobs = {
    checkpoint: vi.fn(async (input: Record<string, unknown>) => {
      checkpoints.push(input);
      job = { ...job, planState: input['planState'] as never };
      return job;
    }),
  };
  const sources = {
    unreadVideos: vi.fn(async (_id: string, _hosts: unknown, limit: number) =>
      urls.slice(0, limit),
    ),
    idOfUrl: vi.fn(async (_id: string, url: string) => `source-${String(urls.indexOf(url))}`),
  };
  const reads = { read: vi.fn(answer) };
  const spend = {
    runInScope: async (_scope: unknown, work: () => Promise<unknown>) => work(),
    runOnLedger: (work: () => unknown) => work(),
    recordCost: vi.fn(),
  };
  const charges = { optionUsageOf: vi.fn(async () => new Map([[Key.AUDIOVISUAL_VIDEO, used]])) };
  const manager = new DeepJobVideoManager(
    charges as never,
    ledger as never,
    jobs as never,
    sources as never,
    reads as never,
    spend as never,
  );
  const turn = (reason = DeepJobStopReason.SATURATED) =>
    manager.turn(
      {
        job,
        leaseToken: 'lease',
        startedAt: Date.now(),
        limits: {},
        settings: { searchIntervalMs: 0 },
      } as never,
      reason,
    );
  const work = () => optionWorkOf(planStateOf(job.planState), Key.AUDIOVISUAL_VIDEO);
  return { turn, work, ledger, jobs, sources, reads, spend, checkpoints };
}

describe('the video option', () => {
  it('chooses its videos once, then reads one per slice and charges the words that arrived', async () => {
    const t = build();

    expect((await t.turn())?.step).toBe(DeepJobStep.CONTINUE);
    expect(t.sources.unreadVideos).toHaveBeenCalledWith('job-1', expect.any(Array), 2);
    expect(t.reads.read).not.toHaveBeenCalled();
    await t.turn();

    expect(t.ledger.open).toHaveBeenCalledWith(
      expect.anything(),
      'video:source-0',
      1_500,
      Key.AUDIOVISUAL_VIDEO,
    );
    expect(t.ledger.settle).toHaveBeenCalledWith(expect.anything(), 'video:source-0', 700);
    expect(t.spend.recordCost).toHaveBeenCalledTimes(1);
    expect(t.checkpoints.at(-1)).toMatchObject({
      add: { pagesRead: 1, pagesAttempted: 1, vendorCostMicroUsd: 700 },
      triedSourceIds: ['source-0'],
      readPages: [expect.objectContaining({ id: 'source-0' })],
    });
    await t.turn();
    expect(t.work()).toMatchObject({ done: 2, failed: 0, ended: true });
    expect(await t.turn()).toBeNull();
    expect(t.reads.read).toHaveBeenCalledTimes(2);
  });

  it('gives the hold back for a video without words that the vendor did not bill', async () => {
    const t = build({ answer: async () => ({ record: null, costMicroUsd: 0 }) });
    await t.turn();
    await t.turn();

    expect(t.ledger.release).toHaveBeenCalledWith(expect.anything(), 'video:source-0');
    expect(t.ledger.settle).not.toHaveBeenCalled();
    expect(t.work()).toMatchObject({ done: 0, failed: 1 });
  });

  it('keeps a billed read without words as an unknown charge, never a sold unit', async () => {
    const t = build({ answer: async () => ({ record: null, costMicroUsd: 400 }) });
    await t.turn();
    await t.turn();

    expect(t.ledger.unknown).toHaveBeenCalledWith(expect.anything(), 'video:source-0', 400);
    expect(t.spend.recordCost).not.toHaveBeenCalled();
    expect(t.work()).toMatchObject({ done: 0, failed: 1 });
  });

  it('keeps an unanswered read as an unknown charge and goes on', async () => {
    const t = build({
      answer: async () => {
        throw new Error('vendor is down');
      },
    });
    await t.turn();

    expect((await t.turn())?.step).toBe(DeepJobStep.CONTINUE);
    expect(t.ledger.unknown).toHaveBeenCalledWith(expect.anything(), 'video:source-0', null);
  });

  it('never pays twice for a read a crashed worker had asked for', async () => {
    const t = build({ hold: DeepJobHoldResult.REPEAT });
    await t.turn();
    await t.turn();

    expect(t.reads.read).not.toHaveBeenCalled();
    expect(t.ledger.settle).not.toHaveBeenCalled();
    expect(t.work()).toMatchObject({ failed: 1 });
  });

  it.each([
    ['the hold has no room', { hold: DeepJobHoldResult.NO_ROOM }],
    ['the line is used up', { used: 3_000n }],
  ])('stops and reads nothing when %s', async (_name, setup) => {
    const t = build(setup);
    await t.turn();
    await t.turn();

    expect(t.reads.read).not.toHaveBeenCalled();
    expect(t.work()).toMatchObject({ ended: true, done: 0, failed: 0 });
  });

  it('sells nothing when the job found no video', async () => {
    const t = build({ urls: [] });
    await t.turn();

    expect(t.work()).toMatchObject({ started: 0, done: 0 });
    expect(t.reads.read).not.toHaveBeenCalled();
  });

  it.each([
    ['the job bought no video option', { optionCaps: null }, DeepJobStopReason.SATURATED],
    ['the job holds no money rows', { applies: false }, DeepJobStopReason.SATURATED],
    ['the providers are gone', {}, DeepJobStopReason.PROVIDERS_UNAVAILABLE],
    ['the owner stopped it', {}, DeepJobStopReason.CANCELLED_BY_USER],
  ])('does nothing when %s', async (_name, setup, reason) => {
    const t = build(setup);

    expect(await t.turn(reason)).toBeNull();
    expect(t.jobs.checkpoint).not.toHaveBeenCalled();
  });

  it('reports a lost lease', async () => {
    const t = build();
    t.jobs.checkpoint.mockResolvedValueOnce(null as never);

    expect((await t.turn())?.step).toBe(DeepJobStep.LOST);
  });

  it('runs before the job stops, and is wired into the module', async () => {
    const video = { turn: vi.fn(async () => null) };
    const harness = makeHarness({ video });
    harness.store.add(makeJob({ maxQueries: 1 }));

    for (let turn = 0; turn < 40 && harness.store.finals.length === 0; turn += 1) {
      await harness.worker.processNext();
    }

    expect(video.turn).toHaveBeenCalled();
    expect(Reflect.getMetadata('providers', DeepResearchModule)).toContain(DeepJobVideoManager);
  });
});
