import { describe, expect, it } from 'vitest';

import {
  DeepResearchApiCode,
  DeepResearchBlockReason,
  DeepResearchChatStatus,
  DeepResearchGateKind,
  DeepResearchPreflightWarning,
  DeepResearchReadRoute,
  DeepResearchSourceOwnership,
  DeepResearchStage,
} from '@/enums/deep-research-chat.enum';
import { DeepResearchRefusal } from '@/enums/deep-research.enum';
import type {
  DeepResearchAllowance,
  DeepResearchChatJob,
  DeepResearchPreflight,
  DeepResearchWireJob,
} from '@/types/deep-research-chat.types';
import type { DeepResearchEligibility } from '@/types/deep-research.types';
import {
  buildDeepResearchEntry,
  buildDeepResearchGate,
  canCancelDeepJob,
  deepCardPollDelay,
  readDeepResearchApiCode,
  readDeepResearchJobId,
  readDeepResearchSuggestion,
  toDeepResearchChatJob,
} from '@/utilities/deep-research-chat.utility';

const allowance = (over: Partial<DeepResearchAllowance> = {}): DeepResearchAllowance => ({
  size: 'STANDARD',
  limit: 5,
  used: 2,
  remaining: 3,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 5_000_000,
  exempt: false,
  blockedBy: null,
  ...over,
});

const eligibility = (
  over: Partial<DeepResearchEligibility> = {},
  a: DeepResearchAllowance | null = allowance(),
): DeepResearchEligibility => ({
  available: true,
  reason: null,
  caps: null,
  monthlyJobs: 5,
  jobsUsedThisMonth: 2,
  estimatedMaxCostMicroUsd: 0,
  pricesSet: true,
  ...(a === null ? {} : { allowance: a }),
  ...over,
});

describe('the dropdown entry', () => {
  it('is absent while the feature is off, unreadable, unknown or the server is old', () => {
    expect(buildDeepResearchEntry(undefined, 'en')).toBeNull();
    expect(
      buildDeepResearchEntry(eligibility({ reason: DeepResearchRefusal.SWITCHED_OFF }), 'en'),
    ).toBeNull();
    expect(
      buildDeepResearchEntry(eligibility({ reason: DeepResearchRefusal.PLAN_UNREADABLE }), 'en'),
    ).toBeNull();
    expect(buildDeepResearchEntry(eligibility({}, null), 'en')).toBeNull();
  });

  it('says how many are left, then the price once the count is used', () => {
    expect(buildDeepResearchEntry(eligibility(), 'en')).toMatchObject({
      selectable: true,
      captionKey: 'deepResearchJobs.allowance.left',
      captionParams: { remaining: 3, limit: 5 },
    });
    const used = buildDeepResearchEntry(
      eligibility({}, allowance({ remaining: 0, used: 5 })),
      'en',
    );
    expect(used?.captionKey).toBe('deepResearchJobs.allowance.noneLeft');
    expect(used?.captionParams).toEqual({ price: '$1.00' });
  });

  it('is included for an unlimited plan and for an exempt account', () => {
    expect(
      buildDeepResearchEntry(eligibility({}, allowance({ limit: null, remaining: null })), 'en')
        ?.captionKey,
    ).toBe('deepResearchJobs.allowance.unlimited');
    expect(
      buildDeepResearchEntry(eligibility({}, allowance({ exempt: true })), 'en')?.captionKey,
    ).toBe('deepResearchJobs.allowance.exempt');
  });

  it('gives the reason when blocked; only "no credit" can still be picked (to see the top-up link)', () => {
    const noCredit = buildDeepResearchEntry(
      eligibility({}, allowance({ blockedBy: DeepResearchBlockReason.NO_CREDIT_OR_LIMIT })),
      'en',
    );
    expect(noCredit).toMatchObject({
      selectable: true,
      captionKey: 'deepResearchChat.blocked.noCreditOrLimit',
    });
    const email = buildDeepResearchEntry(
      eligibility({}, allowance({ blockedBy: DeepResearchBlockReason.EMAIL_NOT_VERIFIED })),
      'en',
    );
    expect(email).toMatchObject({ selectable: false });
  });
});

const preflight = (over: Partial<DeepResearchPreflight>): DeepResearchPreflight => ({
  provider: 'p',
  model: 'm',
  contextWindowTokens: 128_000,
  maxOutputTokens: 16_000,
  warnings: [],
  estimatedTokens: 30_000,
  remainingTokens: null,
  fits: true,
  ...over,
});

describe('the box before sending', () => {
  const base = {
    eligibleAllowance: allowance(),
    preflight: null as DeepResearchPreflight | null,
    locale: 'en',
  };

  it('sends at once when nothing needs saying', () => {
    expect(buildDeepResearchGate(base).kind).toBe(DeepResearchGateKind.NONE);
    expect(buildDeepResearchGate({ ...base, eligibleAllowance: null }).kind).toBe(
      DeepResearchGateKind.NONE,
    );
  });

  it('warns about the model limits and about the AI allowance, from the server preflight', () => {
    const gate = buildDeepResearchGate({
      ...base,
      preflight: preflight({
        warnings: [
          DeepResearchPreflightWarning.SMALL_CONTEXT,
          DeepResearchPreflightWarning.SMALL_OUTPUT,
          DeepResearchPreflightWarning.UNKNOWN_LIMITS,
        ],
        fits: false,
      }),
    });
    expect(gate.kind).toBe(DeepResearchGateKind.WARN);
    expect(gate.notices.map((n) => n.key)).toEqual([
      'deepResearchChat.gate.weakModel',
      'deepResearchChat.gate.smallOutput',
      'deepResearchChat.gate.unknownLimits',
      'deepResearchChat.gate.allowanceShort',
    ]);
  });

  it('says nothing when there is no preflight (AUTO, or the check failed) or it is clean', () => {
    expect(buildDeepResearchGate(base).kind).toBe(DeepResearchGateKind.NONE);
    expect(buildDeepResearchGate({ ...base, preflight: preflight({}) }).kind).toBe(
      DeepResearchGateKind.NONE,
    );
  });

  it('asks for the paid confirmation, with the price, every time the count is used', () => {
    const gate = buildDeepResearchGate({
      ...base,
      eligibleAllowance: allowance({ remaining: 0, used: 5 }),
    });
    expect(gate).toMatchObject({
      kind: DeepResearchGateKind.PAID,
      price: '$1.00',
      priceMicroUsd: 1_000_000,
    });
  });

  it('refuses with no credit and no count, or too little credit for one job', () => {
    expect(
      buildDeepResearchGate({
        ...base,
        eligibleAllowance: allowance({ blockedBy: DeepResearchBlockReason.NO_CREDIT_OR_LIMIT }),
      }).kind,
    ).toBe(DeepResearchGateKind.NO_CREDIT);
    expect(
      buildDeepResearchGate({
        ...base,
        eligibleAllowance: allowance({ remaining: 0, creditAvailableMicroUsd: 500_000 }),
      }).kind,
    ).toBe(DeepResearchGateKind.NO_CREDIT);
  });

  it('never charges an exempt account and blocks the other reasons', () => {
    expect(
      buildDeepResearchGate({
        ...base,
        eligibleAllowance: allowance({ exempt: true, remaining: 0 }),
      }).kind,
    ).toBe(DeepResearchGateKind.NONE);
    expect(
      buildDeepResearchGate({
        ...base,
        eligibleAllowance: allowance({ blockedBy: DeepResearchBlockReason.ACCOUNT_TOO_NEW }),
      }),
    ).toMatchObject({ kind: DeepResearchGateKind.BLOCKED });
  });
});

describe('reading a message', () => {
  it('reads the job id only from a Deep research message', () => {
    const deepResearch = (jobId: string) => ({ type: 'deep_research', deepResearch: { jobId } });
    expect(readDeepResearchJobId(deepResearch('j1'))).toBe('j1');
    expect(
      readDeepResearchJobId({ type: 'image_generation', deepResearch: { jobId: 'j1' } }),
    ).toBeNull();
    expect(readDeepResearchJobId(deepResearch(''))).toBeNull();
    expect(readDeepResearchJobId({ type: 'deep_research', jobId: 'j1' })).toBeNull();
    expect(readDeepResearchJobId(null)).toBeNull();
  });

  it('reads AUTO suggestions and ignores malformed ones', () => {
    expect(readDeepResearchSuggestion({ deepResearchSuggestion: { suggested: true } })).toEqual({
      suggested: true,
    });
    expect(readDeepResearchSuggestion({ deepResearchSuggestion: { suggested: false } })).toBeNull();
    expect(readDeepResearchSuggestion({ deepResearchSuggestion: 'x' })).toBeNull();
  });

  it('reads every refusal code of the send route and the job routes', () => {
    expect(readDeepResearchApiCode({ code: 'DEEP_RESEARCH_CONSENT_REQUIRED' })).toBe(
      DeepResearchApiCode.CONSENT_REQUIRED,
    );
    expect(readDeepResearchApiCode({ code: 'OTHER' })).toBeNull();
    expect(readDeepResearchApiCode(new Error('x'))).toBeNull();
  });
});

describe('polling and cancelling', () => {
  const job = (over: Partial<DeepResearchChatJob> = {}): DeepResearchChatJob => ({
    id: 'j',
    status: DeepResearchChatStatus.RUNNING,
    stage: null,
    queuePosition: null,
    queriesUsed: 0,
    pagesRead: 0,
    sourcesFound: 0,
    createdAt: '2026-12-17T10:00:00.000Z',
    finishedAt: null,
    threadId: null,
    ...over,
  });
  const now = Date.parse('2026-12-17T10:10:00.000Z');

  it('polls only while visible and running', () => {
    expect(deepCardPollDelay(job(), true, now)).toBeGreaterThan(0);
    expect(deepCardPollDelay(job(), false, now)).toBe(false);
    expect(deepCardPollDelay(null, true, now)).toBe(false);
    for (const status of [
      DeepResearchChatStatus.COMPLETED,
      DeepResearchChatStatus.COMPLETED_PARTIAL,
      DeepResearchChatStatus.CANCELLED,
      DeepResearchChatStatus.FAILED,
    ]) {
      expect(deepCardPollDelay(job({ status }), true, now)).toBe(false);
    }
  });

  it('stops for a job older than the age bound', () => {
    const old = now + 26 * 60 * 60 * 1000;
    expect(deepCardPollDelay(job(), true, old)).toBe(false);
  });

  it('offers cancel while queued or running, not while writing', () => {
    expect(canCancelDeepJob(job())).toBe(true);
    expect(canCancelDeepJob(job({ status: DeepResearchChatStatus.QUEUED }))).toBe(true);
    expect(canCancelDeepJob(job({ status: DeepResearchChatStatus.WRITING }))).toBe(false);
  });
});

describe('reading the job research-service sends', () => {
  // Shape of research-service `DeepJobView` + `DeepJobDetail.sources` (admission and jobs-page slices).
  const wire: DeepResearchWireJob = {
    id: 'job-1',
    status: DeepResearchChatStatus.COMPLETED_PARTIAL,
    stage: 'DONE',
    queuePosition: null,
    languages: ['en', 'fr'],
    hasReport: true,
    queriesUsed: 30,
    pagesRead: 12,
    sourcesFound: 40,
    createdAt: '2026-12-17T10:00:00.000Z',
    finishedAt: '2026-12-17T10:30:00.000Z',
    threadId: 'thread-1',
    sources: [
      {
        id: 's2',
        url: 'https://example.net/b',
        host: 'example.net',
        title: null,
        sourceType: 'BLOG',
        language: null,
        readRoute: DeepResearchReadRoute.SNIPPET,
        ownershipLabel: null,
        ownershipSource: null,
        read: false,
        failureCode: 'BLOCKED',
        citationIndex: 2,
      },
      {
        id: 's1',
        url: 'https://example.org/a',
        host: 'example.org',
        title: 'A',
        sourceType: 'NEWS',
        language: 'en',
        readRoute: DeepResearchReadRoute.LIVE,
        ownershipLabel: DeepResearchSourceOwnership.STATE,
        ownershipSource: 'registry',
        read: true,
        failureCode: null,
        citationIndex: 1,
      },
    ],
  };

  it('numbers and orders sources, treats a missing label as unknown, builds coverage from counters', () => {
    const job = toDeepResearchChatJob(wire);
    expect(job.sources?.map((s) => [s.index, s.ownershipLabel])).toEqual([
      [1, DeepResearchSourceOwnership.STATE],
      [2, DeepResearchSourceOwnership.UNKNOWN],
    ]);
    expect(job.coverage).toEqual({
      searches: 30,
      linksSeen: 40,
      pagesRead: 12,
      pagesReplaced: 0,
      pagesNotOpened: 1,
      languages: ['en', 'fr'],
    });
    expect(job.stage).toBe(DeepResearchStage.DONE);
  });

  it('shows an unknown stage name as no stage', () => {
    expect(toDeepResearchChatJob({ ...wire, stage: 'SOMETHING_NEW' }).stage).toBeNull();
  });
});

describe('buildDeepResearchGate with budget terms', () => {
  const terms = {
    minMicroUsd: 1_000_000,
    maxMicroUsd: 20_000_000,
    defaultMicroUsd: 2_000_000,
    marginBps: 1060,
  };
  const used = (over: Partial<DeepResearchAllowance> = {}): DeepResearchAllowance =>
    allowance({ remaining: 0, used: 5, budget: terms, ...over });
  const gate = (a: DeepResearchAllowance) =>
    buildDeepResearchGate({ eligibleAllowance: a, preflight: null, locale: 'en' });

  it('offers the picker when the monthly jobs are used and credit covers the smallest budget', () => {
    const view = gate(used({ creditAvailableMicroUsd: 4_000_000 }));
    expect(view.kind).toBe(DeepResearchGateKind.PAID);
    expect(view.budget).toEqual({
      minMicroUsd: 1_000_000,
      maxMicroUsd: 4_000_000,
      initialMicroUsd: 2_000_000,
      marginBps: 1060,
    });
    expect(view.priceMicroUsd).toBe(2_000_000);
  });

  it('refuses with the top-up link when there is no credit', () => {
    expect(gate(used({ creditAvailableMicroUsd: 0 })).kind).toBe(DeepResearchGateKind.NO_CREDIT);
  });

  it('asks nothing while included jobs remain', () => {
    expect(gate(allowance({ budget: terms })).kind).toBe(DeepResearchGateKind.NONE);
  });

  it('keeps the flat price when the server sent unreadable terms', () => {
    const view = gate(used({ budget: { ...terms, minMicroUsd: 0 } }));
    expect(view.kind).toBe(DeepResearchGateKind.PAID);
    expect(view.budget).toBeUndefined();
  });
});
