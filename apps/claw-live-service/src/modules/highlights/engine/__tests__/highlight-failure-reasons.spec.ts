// ADR-305: a failed job names why, for the owner (plain codes, no model) and for an administrator
// (with the pick), and says whose side each reason is. The 2026-12-14 production job is the fixture:
// three picks answered with cut-off replies, the rest of their units then failed as "quorum".

import {
  HighlightErrorCode,
  HighlightFailureSide,
  highlightFailureSideOf,
  HighlightStage,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_FAILURE_REASONS_MAX } from '../../contracts/constants/highlight-failure-reasons.constants';
import { HIGHLIGHT_USER_CAUSED_FAILURE_CODES } from '../../contracts/constants/highlight-monthly-quota.constants';
import {
  parseHighlightFailureReasons,
  toHighlightAdminFailureReasons,
  toHighlightOwnerFailureReasons,
} from '../../contracts/schemas/highlight-failure-reasons.schema';
import { HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES } from '../../jobs/constants/highlight-continue.constants';
import { buildHighlightFailureReasons } from '../utilities/highlight-failure-reasons.utility';

const PICKS = [
  { position: 0, provider: 'ANTHROPIC', model: 'claude-fable-5-2' },
  { position: 1, provider: 'ANTHROPIC', model: 'claude-haiku-5-5' },
];
const CUT = HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF;
const QUORUM = HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM;

const unit = (stage: string, unitKey: string, errorCode: string | null) => ({
  stage,
  unitKey,
  errorCode,
});

describe('buildHighlightFailureReasons', () => {
  it('names the pick and the reason of each failed judge batch, and drops the quorum echo', () => {
    const reasons = buildHighlightFailureReasons(
      [{ stage: 'JUDGE', errorCode: QUORUM }],
      [
        unit('JUDGE', 'model:0:batch:0', CUT),
        unit('JUDGE', 'model:0:batch:1', CUT),
        unit('JUDGE', 'model:1:batch:0', CUT),
        unit('JUDGE', 'model:1:batch:1', QUORUM),
        unit('JUDGE', 'model:1:batch:2', QUORUM),
      ],
      PICKS,
    );

    expect(reasons).toEqual([
      {
        stage: HighlightStage.JUDGE,
        code: CUT,
        side: HighlightFailureSide.SYSTEM,
        provider: 'ANTHROPIC',
        model: 'claude-fable-5-2',
        count: 2,
      },
      {
        stage: HighlightStage.JUDGE,
        code: CUT,
        side: HighlightFailureSide.SYSTEM,
        provider: 'ANTHROPIC',
        model: 'claude-haiku-5-5',
        count: 1,
      },
    ]);
  });

  it('puts a plan or credit refusal on the user’s side', () => {
    const reasons = buildHighlightFailureReasons(
      [{ stage: 'JUDGE', errorCode: QUORUM }],
      [unit('JUDGE', 'model:0:batch:0', HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED)],
      PICKS,
    );

    expect(reasons[0]).toMatchObject({ side: HighlightFailureSide.USER, count: 1 });
  });

  it('keeps only quorum when nothing else is known, and the stage’s own code when no unit failed', () => {
    expect(
      buildHighlightFailureReasons(
        [{ stage: 'JUDGE', errorCode: QUORUM }],
        [unit('JUDGE', 'model:0:batch:0', QUORUM)],
        PICKS,
      ),
    ).toHaveLength(1);
    expect(
      buildHighlightFailureReasons(
        [{ stage: 'SCAN', errorCode: 'HIGHLIGHT_TOO_MANY_GAPS' }],
        [],
        PICKS,
      ),
    ).toEqual([
      expect.objectContaining({
        stage: 'SCAN',
        code: 'HIGHLIGHT_TOO_MANY_GAPS',
        provider: null,
        model: null,
      }),
    ]);
  });

  it('ignores units of stages that did not fail, an unknown stage, and turns an unknown code into STAGE_FAILED', () => {
    const reasons = buildHighlightFailureReasons(
      [{ stage: 'JUDGE', errorCode: QUORUM }],
      [
        unit('RESEARCH', 'identify', HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE),
        unit('JUDGE', 'model:0:batch:0', 'provider said: secret-looking text'),
        unit('NOT_A_STAGE', 'x', CUT),
      ],
      PICKS,
    );

    expect(reasons).toEqual([
      expect.objectContaining({ code: HighlightErrorCode.HIGHLIGHT_STAGE_FAILED }),
    ]);
    expect(JSON.stringify(reasons)).not.toContain('secret');
  });

  it('is bounded', () => {
    const units = Array.from({ length: 200 }, (_value, index) =>
      unit('JUDGE', `model:${String(index % 5)}:batch:${String(index)}`, CUT),
    );
    const picks = Array.from({ length: 5 }, (_value, position) => ({
      position,
      provider: `P${String(position)}`,
      model: `m${String(position)}`,
    }));

    expect(
      buildHighlightFailureReasons([{ stage: 'JUDGE', errorCode: QUORUM }], units, picks).length,
    ).toBeLessThanOrEqual(HIGHLIGHT_FAILURE_REASONS_MAX);
  });
});

describe('what the owner and the administrator read', () => {
  const stored = buildHighlightFailureReasons(
    [{ stage: 'JUDGE', errorCode: QUORUM }],
    [unit('JUDGE', 'model:0:batch:0', CUT), unit('JUDGE', 'model:1:batch:0', CUT)],
    PICKS,
  );

  it('the owner gets plain codes only, equal reasons of two picks summed', () => {
    const view = toHighlightOwnerFailureReasons(parseHighlightFailureReasons(stored));

    expect(view).toEqual([
      { stage: 'JUDGE', code: CUT, side: HighlightFailureSide.SYSTEM, count: 2 },
    ]);
    expect(JSON.stringify(view)).not.toMatch(/claude|ANTHROPIC/);
  });

  it('the administrator also gets the provider and the model', () => {
    const view = toHighlightAdminFailureReasons(parseHighlightFailureReasons(stored));

    expect(view.map((reason) => reason.model)).toEqual(['claude-fable-5-2', 'claude-haiku-5-5']);
  });

  it('an older job, null or a broken value reads as none', () => {
    expect(parseHighlightFailureReasons(null)).toEqual([]);
    expect(parseHighlightFailureReasons([{ stage: 'JUDGE', code: 'x' }])).toEqual([]);
    expect(parseHighlightFailureReasons('text')).toEqual([]);
  });
});

describe('the new system reasons never cost the user a job (ADR-305)', () => {
  const ours = [
    HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
    HighlightErrorCode.HIGHLIGHT_UNPAID_LIMIT_REACHED,
    HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM,
  ];

  it.each(ours)(
    '%s is the system’s side, not in the monthly quota list, and continuable',
    (code) => {
      expect(highlightFailureSideOf(code)).toBe(HighlightFailureSide.SYSTEM);
      expect(HIGHLIGHT_USER_CAUSED_FAILURE_CODES).not.toContain(code);
      expect(HIGHLIGHT_NOT_CONTINUABLE_FAILURE_CODES).not.toContain(code);
    },
  );

  it('every code that counts against the monthly quota is on the user’s side', () => {
    for (const code of HIGHLIGHT_USER_CAUSED_FAILURE_CODES) {
      expect(highlightFailureSideOf(code)).toBe(HighlightFailureSide.USER);
    }
  });
});
