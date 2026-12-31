import { describe, expect, it } from 'vitest';

import {
  DeepResearchChatStatus,
  DeepResearchReadRoute,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import type { DeepResearchPreflight, DeepResearchWireJob } from '@/types/deep-research-chat.types';
import {
  buildDeepResearchGate,
  deepFocusOf,
  readDeepResearchCardMeta,
  readDeepResearchSuggestion,
  sourceTypeKeyOf,
  toDeepResearchChatJob,
} from '@/utilities/deep-research-chat.utility';

const source = (over: Record<string, unknown>) => ({
  id: 's',
  url: 'https://example.org/a',
  host: 'example.org',
  title: null,
  sourceType: 'news',
  language: 'en',
  readRoute: DeepResearchReadRoute.LIVE,
  ownershipLabel: null,
  ownershipSource: null,
  read: true,
  failureCode: null,
  citationIndex: null,
  ...over,
});

const wire = (sources: unknown[], over: Partial<DeepResearchWireJob> = {}): DeepResearchWireJob =>
  ({
    id: 'j',
    status: DeepResearchChatStatus.COMPLETED,
    stage: null,
    queuePosition: null,
    queriesUsed: 10,
    pagesRead: 7,
    sourcesFound: 30,
    createdAt: '2026-12-17T10:00:00.000Z',
    finishedAt: '2026-12-17T10:30:00.000Z',
    threadId: 't',
    sources,
    ...over,
  }) as DeepResearchWireJob;

describe('the chat card coverage counts', () => {
  it('counts pages read another way and pages that could not be opened apart', () => {
    const job = toDeepResearchChatJob(
      wire([
        source({ id: '1' }),
        source({ id: '2', readRoute: DeepResearchReadRoute.ARCHIVE }),
        source({ id: '3', readRoute: DeepResearchReadRoute.FEED }),
        source({
          id: '4',
          read: false,
          readRoute: DeepResearchReadRoute.SNIPPET,
          failureCode: 'TIMEOUT',
        }),
      ]),
    );
    expect(job.coverage).toMatchObject({ pagesRead: 7, pagesReplaced: 2, pagesNotOpened: 1 });
    expect(job.sources?.[3]).toMatchObject({ read: false });
  });

  it('shows the writing stage while the job writes and sent no stage name', () => {
    const job = toDeepResearchChatJob(wire([], { status: DeepResearchChatStatus.WRITING }));
    expect(job.stage).toBe(DeepResearchStage.WRITING);
  });

  it('knows the source kinds it has words for and not the others', () => {
    expect(sourceTypeKeyOf('OFFICIAL')).toBe('deepResearchJobs.sourceType.official');
    expect(sourceTypeKeyOf('mystery')).toBeNull();
  });
});

describe('what the server stored on the message', () => {
  it("maps the stored stage keys to this screen's words and ignores unknown ones", () => {
    const meta = readDeepResearchCardMeta({
      deepResearch: {
        narration: { key: 'deepResearch.stage.noting', params: { done: 1, total: 4 } },
        partialReason: 'sources-only',
        reportWords: 4000,
        language: 'ar',
      },
    });
    expect(meta).toEqual({
      narration: { key: 'deepResearchChat.stage.notes', params: { done: 1, total: 4 } },
      sourcesOnly: true,
      reportWords: 4000,
      language: 'ar',
    });
    expect(
      readDeepResearchCardMeta({ deepResearch: { narration: { key: 'x.y' } } }).narration,
    ).toBeNull();
    expect(readDeepResearchCardMeta(null).sourcesOnly).toBe(false);
  });

  it('keeps the model check the suggestion carries and drops a malformed one', () => {
    const check = { provider: 'p', model: 'm', fits: true, warnings: [] };
    expect(
      readDeepResearchSuggestion({ deepResearchSuggestion: { suggested: true, preflight: check } }),
    ).toMatchObject({ suggested: true, preflight: check });
    expect(
      readDeepResearchSuggestion({ deepResearchSuggestion: { suggested: true, preflight: 3 } }),
    ).toEqual({ suggested: true });
    expect(readDeepResearchSuggestion({})).toBeNull();
  });

  it('uses the pages that failed for "could not be opened" when the server counts them', () => {
    const job = toDeepResearchChatJob(
      wire([source({ id: '1', read: false })], {
        pagesFailed: 5,
        pagesReplaced: 3,
      } as Partial<DeepResearchWireJob>),
    );
    expect(job.coverage).toMatchObject({ pagesNotOpened: 5, pagesReplaced: 3 });
  });
});

describe('a source that was never tried', () => {
  it('is not marked as failed to open, and is not counted as one', () => {
    const job = toDeepResearchChatJob(
      wire([
        source({ id: '1', read: false, readRoute: DeepResearchReadRoute.SNIPPET }),
        source({ id: '2', read: false, failureCode: 'TIMEOUT' }),
      ]),
    );

    expect(job.sources?.map((entry) => entry.openFailed)).toEqual([false, true]);
    expect(job.coverage).toMatchObject({ pagesNotOpened: 1 });
  });
});

describe('the focus a send carries', () => {
  it('trims, caps and drops an empty one', () => {
    expect(deepFocusOf({})).toBeUndefined();
    expect(deepFocusOf({ focus: '   ' })).toBeUndefined();
    expect(deepFocusOf({ focus: '  prices  ' })).toBe('prices');
    expect(deepFocusOf({ focus: 'x'.repeat(900) })?.length).toBe(300);
  });
});

describe('the smaller report choice', () => {
  const allowance = {
    size: 'STANDARD',
    limit: 5,
    used: 1,
    remaining: 4,
    priceMicroUsd: 1_000_000,
    creditAvailableMicroUsd: 0,
    exempt: false,
    blockedBy: null,
  };
  const short: DeepResearchPreflight = {
    provider: 'p',
    model: 'm',
    contextWindowTokens: 1,
    maxOutputTokens: 1,
    warnings: [],
    estimatedTokens: 100,
    remainingTokens: 10,
    fits: false,
  };
  const gate = (preflight: DeepResearchPreflight) =>
    buildDeepResearchGate({ eligibleAllowance: allowance, preflight, locale: 'en' });

  it('offers other writer models and the words only for a report that does not fit', () => {
    const view = gate({
      ...short,
      reportWords: 12000,
      smallerReport: { reportWords: 4000, fits: true, estimatedTokens: 5 },
      options: { otherModels: [{ provider: 'p', model: 'big', estimatedTokens: 90 }] },
    });
    expect(view).toMatchObject({
      reportWords: 12000,
      smallerReportWords: 4000,
      otherModels: [{ model: 'big' }],
    });
  });

  it('is offered only when the full report does not fit and the server says the smaller one does', () => {
    expect(gate({ ...short, smallerReport: { fits: true, estimatedTokens: 5 } })).toMatchObject({
      smallerReportOffered: true,
    });
    expect(gate(short).smallerReportOffered).toBe(false);
    expect(gate({ ...short, smallerReport: { fits: false, estimatedTokens: 50 } })).toMatchObject({
      smallerReportOffered: false,
    });
    expect(
      gate({ ...short, fits: true, smallerReport: { fits: true, estimatedTokens: 5 } })
        .smallerReportOffered,
    ).toBe(false);
  });
});
