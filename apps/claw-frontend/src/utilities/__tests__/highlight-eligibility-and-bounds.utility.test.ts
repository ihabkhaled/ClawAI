// The model picker offers only what the server will accept, and the admin policy editor refuses what
// the server's validator would refuse.

import {
  HighlightErrorCode,
  type HighlightPlanPolicy,
  type HighlightPolicyBounds,
  type HighlightPolicyConfig,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import type { GroupedModels } from '@/types';
import {
  applyHighlightEligibility,
  chunkHighlightModelRefs,
} from '@/utilities/highlight-eligibility.utility';
import { highlightAddedProblems } from '@/utilities/highlight-policy-added.utility';
import { highlightPolicyProblems } from '@/utilities/highlight-policy-bounds.utility';

const groups: GroupedModels[] = [
  {
    provider: 'GEMINI',
    label: 'Google Gemini',
    models: [
      { provider: 'GEMINI', model: 'ok', displayName: 'ok', isLocked: true },
      {
        provider: 'GEMINI',
        model: 'ok-blind',
        displayName: 'ok blind',
        capabilities: [ModelCapabilityBadge.Vision],
        outsideAllowance: true,
      },
      { provider: 'GEMINI', model: 'off-plan', displayName: 'off plan' },
      { provider: 'GEMINI', model: 'unpriced', displayName: 'unpriced' },
      { provider: 'GEMINI', model: 'unanswered', displayName: 'unanswered' },
    ],
  },
  {
    provider: 'ACME',
    label: 'Acme',
    models: [{ provider: 'ACME', model: 'x', displayName: 'x' }],
  },
];

const view = (model: string, refusal: HighlightErrorCode | null, supportsVision = false) => ({
  provider: 'GEMINI',
  model,
  supportsVision,
  refusal,
});

describe('the picker shows only what the server will accept', () => {
  const shown = applyHighlightEligibility(groups, [
    view('ok', null, true),
    view('ok-blind', null, false),
    view('off-plan', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED),
    view('unpriced', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED),
    {
      provider: 'ACME',
      model: 'x',
      supportsVision: false,
      refusal: HighlightErrorCode.HIGHLIGHT_MODEL_NOT_PRICED,
    },
  ]);
  const byName = new Map(shown.flatMap((group) => group.models).map((m) => [m.model, m]));

  it('keeps accepted models selectable, whatever chat said about them', () => {
    expect(byName.get('ok')?.isLocked).toBe(false);
  });

  it("locks, with the app's plan-locked look, what the server refuses as not allowed", () => {
    expect(byName.get('off-plan')?.isLocked).toBe(true);
  });

  it('drops what can never judge, what was not answered, and an emptied provider', () => {
    expect([...byName.keys()]).toEqual(['ok', 'ok-blind', 'off-plan']);
    expect(shown.map((group) => group.provider)).toEqual(['GEMINI']);
  });

  it("takes who can see from the server's answer and drops chat's allowance dimming", () => {
    expect(byName.get('ok')?.capabilities).toContain(ModelCapabilityBadge.Vision);
    expect(byName.get('ok-blind')?.capabilities ?? []).not.toContain(ModelCapabilityBadge.Vision);
    expect(byName.get('ok-blind')?.outsideAllowance).toBeUndefined();
  });

  it('asks in groups the server accepts', () => {
    const refs = Array.from({ length: 450 }, (_unused, index) => ({
      provider: 'A',
      model: String(index),
    }));

    expect(chunkHighlightModelRefs(refs).map((chunk) => chunk.length)).toEqual([200, 200, 50]);
    expect(chunkHighlightModelRefs([])).toEqual([]);
  });
});

const bound = (min: number, max: number) => ({ min, max });
const BOUNDS = {
  global: {
    maxClipMs: bound(15_000, 180_000),
    minClipMs: bound(15_000, 180_000),
    defaultClipMinMs: bound(15_000, 180_000),
    defaultClipMaxMs: bound(15_000, 180_000),
    maxSourceBytes: bound(1, 21_474_836_480),
    defaultApprovedMaxMicroUsd: bound(0, 100_000_000),
    maxApprovedMaxMicroUsd: bound(0, 100_000_000),
    minPickedModels: bound(3, 5),
    maxPickedModels: bound(3, 5),
    minVisionModels: bound(2, 5),
    minJudgeModels: bound(2, 5),
    clipRetentionDays: bound(1, 30),
    jobRetentionDays: bound(1, 365),
  },
  plan: {
    maxClips: bound(1, 50),
    maxOutputHeight: { min: 720, max: 1080, allowed: [720, 1080] },
    priceMicroUsdPerSourceMinute: bound(0, 10_000_000),
    priceMicroUsdPerRendition: bound(0, 100_000_000),
    jobsPerMonth: bound(0, 100_000),
  },
} as unknown as HighlightPolicyBounds;

const PLAN = {
  enabled: true,
  jobsPerMonth: null,
  maxClips: 3,
  maxOutputHeight: 720,
  priceMicroUsdPerSourceMinute: 12_000,
  priceMicroUsdPerRendition: 30_000,
} as HighlightPlanPolicy;

const VALID = {
  minClipMs: 15_000,
  maxClipMs: 180_000,
  defaultClipMinMs: 20_000,
  defaultClipMaxMs: 60_000,
  maxSourceBytes: 8_589_934_592,
  defaultApprovedMaxMicroUsd: 50_000_000,
  maxApprovedMaxMicroUsd: 100_000_000,
  minPickedModels: 3,
  maxPickedModels: 5,
  minVisionModels: 2,
  minJudgeModels: 2,
  clipRetentionDays: 7,
  jobRetentionDays: 90,
  plans: { pro: PLAN, free: { ...PLAN, priceMicroUsdPerSourceMinute: 0 } },
  defaultPlan: { ...PLAN, enabled: false },
} as unknown as HighlightPolicyConfig;

const problems = (changes: Partial<HighlightPolicyConfig>) =>
  highlightPolicyProblems({ ...VALID, ...changes }, BOUNDS);

describe("the policy editor enforces the server's bounds", () => {
  it('finds nothing wrong with a policy the server accepts', () => {
    expect(problems({}).size).toBe(0);
  });

  it('names the range a number left, in the unit the admin types', () => {
    expect(problems({ maxClipMs: 180_001 }).get('maxClipMs')).toEqual({
      messageKey: 'highlights.admin.outOfRange',
      params: { min: '15000', max: '180000' },
    });
    expect(problems({ maxApprovedMaxMicroUsd: 100_000_001 }).get('maxApprovedMaxMicroUsd')).toEqual(
      { messageKey: 'highlights.admin.outOfRange', params: { min: '0.00', max: '100.00' } },
    );
    expect(problems({ maxSourceBytes: 21_474_836_481 }).get('maxSourceBytes')).toEqual({
      messageKey: 'highlights.admin.outOfRange',
      params: { min: '1', max: '20480' },
    });
  });

  it('checks every plan row and the default row, and the listed output heights', () => {
    const found = problems({
      plans: { pro: { ...PLAN, maxClips: 51, maxOutputHeight: 900 } },
      defaultPlan: { ...PLAN, enabled: false, priceMicroUsdPerSourceMinute: 10_000_001 },
    });

    expect(found.get('plans.pro.maxClips')?.messageKey).toBe('highlights.admin.outOfRange');
    expect(found.get('plans.pro.maxOutputHeight')).toEqual({
      messageKey: 'highlights.admin.oneOf',
      params: { values: '720, 1080' },
    });
    expect(found.has('defaultPlan.priceMicroUsdPerSourceMinute')).toBe(true);
  });

  it.each<[Partial<HighlightPolicyConfig>, string, string, string]>([
    [
      { defaultClipMinMs: 14_999 + 1, minClipMs: 20_000 },
      'defaultClipMinMs',
      'notBelow',
      'minClipMs',
    ],
    [{ defaultClipMaxMs: 19_000 }, 'defaultClipMaxMs', 'notBelow', 'defaultClipMinMs'],
    [{ maxClipMs: 30_000 }, 'defaultClipMaxMs', 'notAbove', 'maxClipMs'],
    [{ maxApprovedMaxMicroUsd: 1 }, 'defaultApprovedMaxMicroUsd', 'notAbove', 'maxApprovedMax'],
    [{ minPickedModels: 5, maxPickedModels: 4 }, 'maxPickedModels', 'notBelow', 'minPickedModels'],
    [{ minVisionModels: 4 }, 'minVisionModels', 'notAbove', 'minPickedModels'],
    [{ minJudgeModels: 4 }, 'minJudgeModels', 'notAbove', 'minPickedModels'],
  ])('applies the server rule over two fields: %o', (changes, path, kind, other) => {
    const found = problems(changes).get(path);

    expect(found?.messageKey).toBe(`highlights.admin.${kind}`);
    expect(found?.fieldLabelKey).toBe(`highlights.admin.${other}`);
  });

  it('keeps job records at least as long as the results (ADR-249)', () => {
    const short = problems({ jobRetentionDays: 1, resultRetentionHours: 25 } as never);
    expect(short.get('jobRetentionDays')?.messageKey).toBe('highlights.admin.jobsOutliveResults');
    expect(problems({ jobRetentionDays: 1, resultRetentionHours: 24 } as never).size).toBe(0);
    // The old clip days no longer bound anything.
    expect(problems({ jobRetentionDays: 3 }).size).toBe(0);
  });

  it('keeps the open upload cap of a user at or above the largest upload', () => {
    const MIB = 1_048_576;
    const cap = (settings: object) => problems(settings as never).get('maxOpenUploadBytesPerUser');
    const refused = {
      messageKey: 'highlights.admin.notBelow',
      params: {},
      fieldLabelKey: 'highlights.admin.maxUploadGib',
    };
    expect(cap({ maxUploadBytes: 64 * MIB, maxOpenUploadBytesPerUser: 63 * MIB })).toEqual(refused);
    expect(cap({ maxUploadBytes: 64 * MIB, maxOpenUploadBytesPerUser: 64 * MIB })).toBeUndefined();
    // No upload size named: 4 GiB, which a 2 GiB cap no longer holds (ADR-272).
    expect(cap({ maxOpenUploadBytesPerUser: 2048 * MIB })).toEqual(refused);
    expect(cap({ maxOpenUploadBytesPerUser: 4096 * MIB })).toBeUndefined();
    expect(cap({})).toBeUndefined();
  });

  it('holds the largest upload to the source cap and to 20 GiB (ADR-272)', () => {
    const GIB = 1024 ** 3;
    const upload = (settings: object) => problems(settings as never).get('maxUploadBytes');
    // VALID.maxSourceBytes is 8 GiB.
    expect(upload({ maxUploadBytes: 8 * GIB })).toBeUndefined();
    expect(upload({ maxUploadBytes: 9 * GIB })).toEqual({
      messageKey: 'highlights.admin.notAbove',
      params: {},
      fieldLabelKey: 'highlights.admin.maxSourceMib',
    });
    // A cap above the source cap is measured against the source cap, never above 20 GiB.
    const wide = problems({
      maxSourceBytes: 20 * GIB,
      maxUploadBytes: 20 * GIB,
      maxOpenUploadBytesPerUser: 19 * GIB,
    } as never);
    expect(wide.get('maxOpenUploadBytesPerUser')?.messageKey).toBe('highlights.admin.notBelow');
    const fits = problems({
      maxSourceBytes: 20 * GIB,
      maxUploadBytes: 20 * GIB,
      maxOpenUploadBytesPerUser: 20 * GIB,
    } as never);
    expect(fits.get('maxOpenUploadBytesPerUser')).toBeUndefined();
  });

  it('lets only the free plan have a zero price, and keeps the default plan off', () => {
    const found = problems({
      plans: { pro: { ...PLAN, priceMicroUsdPerRendition: 0 } },
      defaultPlan: { ...PLAN, enabled: true },
    });

    expect(found.get('plans.pro.priceMicroUsdPerRendition')?.messageKey).toBe(
      'highlights.admin.freeOnlyZero',
    );
    expect(found.get('defaultPlan.enabled')?.messageKey).toBe('highlights.admin.defaultPlanOff');
  });

  it('checks nothing when the server sent no bounds', () => {
    expect(highlightPolicyProblems({ ...VALID, maxClipMs: 1 }, undefined).size).toBe(0);
  });
});

describe('the optional byte settings name their range in whole units the field takes', () => {
  it('never shows a one-byte floor as a fraction of a GiB or a MiB', () => {
    const bounds = {
      added: {
        maxUploadBytes: { min: 1, max: 21_474_836_480 },
        maxOpenUploadBytesPerUser: { min: 1, max: 21_474_836_480 },
      },
    } as unknown as HighlightPolicyBounds;
    const found = highlightAddedProblems(
      {
        ...VALID,
        maxUploadBytes: 26_843_545_600,
        maxOpenUploadBytesPerUser: 0,
      } as HighlightPolicyConfig,
      bounds,
    );
    expect(found.get('maxUploadBytes')?.params).toEqual({ min: '1', max: '20' });
    expect(found.get('maxOpenUploadBytesPerUser')?.params).toEqual({ min: '1', max: '20480' });
  });
});
