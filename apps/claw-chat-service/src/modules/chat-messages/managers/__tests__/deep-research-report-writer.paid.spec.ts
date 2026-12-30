import {
  type DeepResearchEvidence,
  DeepResearchOwnershipLabel,
  DeepResearchReadRoute,
  DeepResearchReportOutcome,
  DeepResearchSourceType,
} from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { DeepResearchModelCallError } from '../../../../common/errors';
import {
  fakeBookingRedis,
  FakeDeepReportLedger,
  type FakeRates,
} from '../../__tests__/helpers/fake-deep-report-ledger.helper';
import { DeepResearchMessageState } from '../../enums/deep-research-state.enum';
import {
  DeepResearchRewriteResult,
  DeepResearchWriterOutcome,
} from '../../enums/deep-research-writer-outcome.enum';
import type { DeepResearchSourcesReady } from '../../types/deep-research-writer.types';
import { deepResearchMetadata } from '../../utilities/deep-research-metadata.utility';
import { DeepResearchModelRunnerManager } from '../deep-research-model-runner.manager';
import { DeepResearchReportFundingManager } from '../deep-research-report-funding.manager';
import { DeepResearchReportWriterManager } from '../deep-research-report-writer.manager';
import { DeepResearchSecondReviewManager } from '../deep-research-second-review.manager';

vi.mock('../../utilities/deep-research-sleep.utility', () => ({
  sleep: vi.fn(() => Promise.resolve()),
}));

const payload: DeepResearchSourcesReady = {
  jobId: 'job-1',
  ownerId: 'u1',
  threadId: 'thread-1',
  assistantMessageId: 'msg-1',
  priced: true,
};
const RATES: FakeRates = {
  dear: { input: 5_000_000, output: 25_000_000 },
  cheap: { input: 100_000, output: 400_000 },
};
const CHEAP = { provider: 'OPENAI', model: 'cheap' };

const evidence = (over: Partial<DeepResearchEvidence> = {}): DeepResearchEvidence => ({
  jobId: 'job-1',
  topic: 'Topic',
  focus: null,
  language: 'en',
  subQuestions: ['Q1', 'Q2', 'Q3'],
  sources: Array.from({ length: 9 }, (_, position) => ({
    index: position + 1,
    url: `https://s${String(position)}.example.test/a`,
    host: `s${String(position)}.example.test`,
    title: `Source ${String(position + 1)}`,
    note: 'n'.repeat(1200),
    excerpt: 'e'.repeat(1200),
    sourceType: DeepResearchSourceType.NEWS,
    language: 'en',
    country: null,
    readRoute: DeepResearchReadRoute.LIVE,
    ownershipLabel: DeepResearchOwnershipLabel.MAINSTREAM,
    publishedAt: null,
  })),
  coverage: { searches: 4, linksSeen: 20, pagesRead: 9, pagesNotOpened: 1, languages: ['en'] },
  model: { provider: 'OPENAI', model: 'dear' },
  threadId: 'thread-1',
  assistantMessageId: 'msg-1',
  pricePolicyVersion: 2,
  ...over,
});

type Asked = { model: string; prompt: string; executionOptions: { maxOutputTokens: number } };

/** The real writer, runner and funding; a model that always writes as long as it is allowed to. */
function build(
  reserve: number | null,
  options: { others?: Array<typeof CHEAP>; answer?: (call: Asked) => unknown } = {},
) {
  const ledger = new FakeDeepReportLedger(reserve, RATES);
  const { redis: client, store } = fakeBookingRedis();
  const redis = {
    getClient: () => ({ ...client.getClient(), eval: () => Promise.resolve(1) }),
  };
  const asked: Asked[] = [];
  const access = { hasTokenQuotaRoom: vi.fn(async () => true) };
  const gateway = {
    run: vi.fn(
      async (
        call: Asked & {
          provider: string;
          paygCall?: unknown;
          bundle: { context: { onProviderDispatch?: () => void } };
        },
      ) => {
        asked.push(call);
        call.bundle.context.onProviderDispatch?.();
        const planned = options.answer?.(call);
        if (planned instanceof Error) throw planned;
        return {
          content: 'word [1] '.repeat(Math.floor(call.executionOptions.maxOutputTokens / 3)),
          provider: call.provider,
          model: call.model,
          inputTokens: Math.ceil(call.prompt.length / 4),
          outputTokens: call.executionOptions.maxOutputTokens,
        };
      },
    ),
  };
  const funding = new DeepResearchReportFundingManager(ledger as never, redis as never);
  const runner = new DeepResearchModelRunnerManager(
    { build: vi.fn(async () => ({ context: { threadMessages: [] } })) } as never,
    gateway as never,
    access as never,
    funding,
  );
  const message = {
    id: 'msg-1',
    threadId: 'thread-1',
    content: 'the report',
    metadata: deepResearchMetadata({
      jobId: 'job-1',
      state: DeepResearchMessageState.RESEARCHING,
    }) as unknown,
  };
  const research = {
    readEvidence: vi.fn(async () => evidence()),
    writeBack: vi.fn(async (_job: string, _user: string, _result: Record<string, unknown>) => true),
    reportProgress: vi.fn(async () => {}),
  };
  const stored = vi.fn(async (_id: string, _update: { content: string }) => true);
  const writer = new DeepResearchReportWriterManager(
    research as never,
    {
      findById: vi.fn(async () => message),
      updateAssistantContent: stored,
    } as never,
    { findById: vi.fn(async () => ({ id: 'thread-1', userId: 'u1' })) } as never,
    redis as never,
    { emitContentDelta: vi.fn(), emitCompletion: vi.fn() } as never,
    { register: () => new AbortController(), release: vi.fn() } as never,
    runner,
    { findContextWindowTokens: vi.fn(async () => 200_000) } as never,
    { find: vi.fn(async () => 16_000) } as never,
    {
      resolve: vi.fn(async () => null),
      isUsable: vi.fn(async () => true),
      usableWriters: vi.fn(async (_user: string, except: { model: string }) =>
        (options.others ?? []).filter(({ model }) => model !== except.model),
      ),
    } as never,
    undefined,
    undefined,
    funding,
    new DeepResearchSecondReviewManager(runner),
  );
  const result = () => research.writeBack.mock.calls.at(-1)?.[2] ?? {};
  return { writer, ledger, store, asked, access, research, message, result, stored };
}

const heldOrSpent = (ledger: FakeDeepReportLedger): number =>
  [...ledger.rows.values()].reduce((sum, row) => sum + row.costMicroUsd, 0);

describe('writing a report the job pays for', () => {
  it('writes the whole report with the chosen model when the money covers it, all of it on the job', async () => {
    const t = build(20_000_000);
    await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.WRITTEN);
    expect(t.result()).toMatchObject({
      outcome: DeepResearchReportOutcome.WRITTEN,
      partial: false,
      model: 'dear',
    });
    // Three sections and three closing parts, each granted and booked.
    expect(t.ledger.states()).toEqual(Array.from({ length: 6 }, () => 'SETTLED'));
    expect(t.ledger.booked).toBe(20_000_000 - (t.ledger.reserve ?? 0));
    expect(t.access.hasTokenQuotaRoom).not.toHaveBeenCalled();
  });

  it('turns to a cheaper model that can write all of it before it shortens anything', async () => {
    const t = build(100_000, { others: [CHEAP] });
    await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.WRITTEN);
    expect(t.result()).toMatchObject({ partial: false, model: 'cheap' });
    expect(new Set(t.asked.map(({ model }) => model))).toEqual(new Set(['cheap']));
  });

  it.each([1_000_000, 600_000, 400_000, 250_000, 160_000])(
    'writes a shorter, finished report from %d micro-USD and never spends more',
    async (reserve) => {
      const t = build(reserve);
      await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.WRITTEN);
      expect(t.result()).toMatchObject({ outcome: 'WRITTEN', partial: false, model: 'dear' });
      expect(heldOrSpent(t.ledger)).toBeLessThanOrEqual(reserve);
      expect(t.ledger.reserve).toBeGreaterThanOrEqual(0);
    },
  );

  it('says in the report’s own limits what the money left no room for', async () => {
    const t = build(160_000);
    await t.writer.handle(payload);
    const limits = t.asked.find(({ prompt }) => prompt.includes('could not be verified'))?.prompt;
    expect(limits).toContain("The job's cost limit left no room for");
    expect(limits).not.toContain("reader's choice");
  });

  it('gives the sources, not an error, when no model can write one section', async () => {
    const t = build(500);
    await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.SOURCES_ONLY);
    expect(t.asked).toEqual([]);
    expect(t.result()).toEqual({ outcome: DeepResearchReportOutcome.FAILED });
  });

  it('goes on with another model, still on the job, when the first cannot write', async () => {
    const t = build(20_000_000, {
      others: [CHEAP],
      answer: ({ model }) =>
        model === 'dear' ? new DeepResearchModelCallError('no text', false) : undefined,
    });
    await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.WRITTEN);
    expect(t.result()).toMatchObject({ model: 'cheap' });
    expect(t.access.hasTokenQuotaRoom).not.toHaveBeenCalled();
  });

  it('delivers the report when a cost cannot be booked, keeps it, and books it on the next event', async () => {
    const t = build(20_000_000);
    t.ledger.down.close = true;
    await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.WRITTEN);
    expect(t.ledger.states()).toContain('HELD');
    await vi.waitFor(() => expect(t.store.has('chat:deep-research:bookings:job-1')).toBe(true));

    t.ledger.down.close = false;
    await expect(t.writer.handle(payload)).resolves.toBe(DeepResearchWriterOutcome.ALREADY_DONE);
    expect(t.ledger.states()).not.toContain('HELD');
    expect(t.asked).toHaveLength(6);
  });

  it('books every cost before it says the report is there', async () => {
    const t = build(20_000_000);
    t.research.writeBack.mockImplementation(async () => {
      expect(t.ledger.states()).not.toContain('HELD');
      return true;
    });
    await t.writer.handle(payload);
    expect(t.research.writeBack).toHaveBeenCalledOnce();
  });

  it('asks again later when research-service cannot say what is left', async () => {
    const t = build(20_000_000);
    t.ledger.down.terms = true;
    await expect(t.writer.handle(payload)).rejects.toThrow('unreachable');
    expect(t.asked).toEqual([]);
    expect(t.research.writeBack).not.toHaveBeenCalled();
  });

  it('refuses an event that says the job pays for a job that does not', async () => {
    const t = build(20_000_000);
    t.research.readEvidence.mockResolvedValue(evidence({ pricePolicyVersion: 1 }));
    await expect(t.writer.handle(payload)).resolves.toBe(
      DeepResearchWriterOutcome.REFUSED_NO_GRANT,
    );
    expect(t.asked).toEqual([]);
  });

  it('asks for no grant for a job of the older rule', async () => {
    const t = build(20_000_000);
    t.research.readEvidence.mockResolvedValue(evidence({ pricePolicyVersion: 1 }));
    const { priced: _priced, ...older } = payload;
    await expect(t.writer.handle(older)).resolves.toBe(DeepResearchWriterOutcome.WRITTEN);
    expect(t.ledger.opened).toEqual([]);
    expect(t.access.hasTokenQuotaRoom).toHaveBeenCalledTimes(6);
  });

  it('writes a finished report again on the person’s allowance: the job paid for one', async () => {
    const t = build(20_000_000);
    const again = { userId: 'u1', message: t.message };
    await expect(t.writer.rewrite(again)).resolves.toBe(DeepResearchRewriteResult.SOURCES_GONE);
    t.message.metadata = deepResearchMetadata({
      jobId: 'job-1',
      state: DeepResearchMessageState.WRITTEN,
    });
    await expect(t.writer.rewrite(again)).resolves.toBe(DeepResearchRewriteResult.STARTED);
    await vi.waitFor(() => expect(t.asked).toHaveLength(6));
    expect(t.ledger.opened).toEqual([]);
    expect(t.access.hasTokenQuotaRoom).toHaveBeenCalledTimes(6);
  });
});

describe('the second review of a report', () => {
  const written = async (reviewed: boolean, others: Array<typeof CHEAP>) => {
    const t = build(20_000_000, { others });
    t.research.readEvidence.mockResolvedValue(evidence({ secondReview: reviewed }));
    await t.writer.handle(payload);
    return { t, report: t.stored.mock.calls.at(-1)?.[1].content ?? '' };
  };

  it('is one more call, to a model that did not write it, placed before the sources', async () => {
    const { t, report } = await written(true, [CHEAP]);

    expect(t.asked.map(({ model }) => model)).toEqual([...Array(6).fill('dear'), 'cheap']);
    expect(t.asked.at(-1)?.prompt).toContain('You did not write it');
    expect(report).toContain('Second review');
    expect(report).toContain('_cheap_');
  });

  it.each([
    ['the job did not buy it', false, [CHEAP]],
    ['no other model can write', true, []],
  ])('is not made when %s', async (_name, reviewed, others) => {
    const { t, report } = await written(reviewed, others);

    expect(t.asked).toHaveLength(6);
    expect(report).not.toContain('Second review');
  });
});
