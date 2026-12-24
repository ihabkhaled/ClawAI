import { describe, expect, it } from 'vitest';

import { HighlightErrorCode } from '../highlight-error-code.enum';
import {
  HIGHLIGHT_USER_SIDE_ERROR_CODES,
  highlightFailureSideOf,
} from '../highlight-failure-side.constants';
import { HighlightFailureSide } from '../highlight-failure-side.enum';

// ADR-305: ONE table says whose side a Highlight failure is on.
describe('highlightFailureSideOf', () => {
  it.each([
    HighlightErrorCode.HIGHLIGHT_INSUFFICIENT_CREDIT,
    HighlightErrorCode.HIGHLIGHT_DAILY_TOKENS_EXHAUSTED,
    HighlightErrorCode.HIGHLIGHT_PLAN_USAGE_LIMIT_REACHED,
    HighlightErrorCode.HIGHLIGHT_DAILY_JOB_LIMIT,
    HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED,
    HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG,
    HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE,
  ])('%s is the user’s side', (code) => {
    expect(highlightFailureSideOf(code)).toBe(HighlightFailureSide.USER);
  });

  it.each([
    HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM,
    HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
    HighlightErrorCode.HIGHLIGHT_UNPAID_LIMIT_REACHED,
    HighlightErrorCode.HIGHLIGHT_CAPACITY,
    HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT,
    HighlightErrorCode.HIGHLIGHT_STAGE_FAILED,
  ])('%s is ours', (code) => {
    expect(highlightFailureSideOf(code)).toBe(HighlightFailureSide.SYSTEM);
  });

  it('a code nobody classified is ours', () => {
    expect(highlightFailureSideOf('SOMETHING_NEW')).toBe(HighlightFailureSide.SYSTEM);
  });

  it('lists only codes that exist, once each', () => {
    const all = new Set<string>(Object.values(HighlightErrorCode));
    expect(HIGHLIGHT_USER_SIDE_ERROR_CODES.every((code) => all.has(code))).toBe(true);
    expect(new Set(HIGHLIGHT_USER_SIDE_ERROR_CODES).size).toBe(
      HIGHLIGHT_USER_SIDE_ERROR_CODES.length,
    );
  });
});
