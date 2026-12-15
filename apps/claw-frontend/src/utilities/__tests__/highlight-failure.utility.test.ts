import { HighlightErrorCode, HighlightFailureSide, HighlightStage } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_ERROR_MESSAGES } from '@/constants/highlight-error.constants';
import { englishT as t } from '@/utilities/__tests__/highlight-ui.fixture';
import {
  highlightAdminSideKey,
  highlightFailureReasonLine,
  highlightFailureSideNoteKey,
  highlightFailureSideOfCode,
} from '@/utilities/highlight-failure.utility';
import { highlightErrorMessageKey } from '@/utilities/highlight-format.utility';

// The codes that can end a job each own a sentence, so none falls back to a generic one (ADR-305).
const OWN_SENTENCE = [
  HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM,
  HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
  HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_INVALID,
  HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
  HighlightErrorCode.HIGHLIGHT_UNPAID_LIMIT_REACHED,
  HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED,
  HighlightErrorCode.HIGHLIGHT_RENDER_FAILED,
  HighlightErrorCode.HIGHLIGHT_TOO_MANY_GAPS,
  HighlightErrorCode.HIGHLIGHT_STAGE_FAILED,
  HighlightErrorCode.HIGHLIGHT_JOB_TIMEOUT,
  HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
];

describe('failure messages', () => {
  it('gives each job-ending code its own sentence, not the generic one', () => {
    const keys = OWN_SENTENCE.map((code) => highlightErrorMessageKey(code));
    expect(new Set(keys).size).toBe(OWN_SENTENCE.length);
    expect(keys).not.toContain('highlights.errors.aiFailed');
    expect(keys).not.toContain('highlights.errors.processingFailed');
    for (const key of keys) {
      expect([key, t(key) === key]).toEqual([key, false]);
    }
  });

  it('maps both new codes', () => {
    expect(HIGHLIGHT_ERROR_MESSAGES[HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF]).toBe(
      'modelReplyCutOff',
    );
    expect(HIGHLIGHT_ERROR_MESSAGES[HighlightErrorCode.HIGHLIGHT_UNPAID_LIMIT_REACHED]).toBe(
      'unpaidLimitReached',
    );
  });
});

describe('failure side', () => {
  it('says plainly whose side it is, from the one shared table', () => {
    const userSide = highlightFailureSideOfCode(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG);
    const ourSide = highlightFailureSideOfCode(HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM);
    expect([userSide, ourSide]).toEqual([HighlightFailureSide.USER, HighlightFailureSide.SYSTEM]);
    expect(t(highlightFailureSideNoteKey(userSide))).toMatch(/your plan, credit/u);
    const ours = t(highlightFailureSideNoteKey(ourSide));
    expect(ours).toMatch(/our side/u);
    expect(ours).toMatch(/monthly jobs/u);
  });

  it('treats a missing or unknown code as ours', () => {
    expect(highlightFailureSideOfCode(null)).toBe(HighlightFailureSide.SYSTEM);
    expect(highlightFailureSideOfCode('SOMETHING_NEW')).toBe(HighlightFailureSide.SYSTEM);
  });

  it('labels the admin badge for each side', () => {
    expect(t(highlightAdminSideKey(HighlightFailureSide.USER))).toBe('User side');
    expect(t(highlightAdminSideKey(HighlightFailureSide.SYSTEM))).toBe('System side');
  });
});

describe('reason line', () => {
  it('names the stage, the plain reason and the count, never a provider or model', () => {
    const line = highlightFailureReasonLine(
      {
        stage: HighlightStage.JUDGE,
        code: HighlightErrorCode.HIGHLIGHT_MODEL_REPLY_CUT_OFF,
        count: 3,
      },
      t,
    );
    expect(line).toContain('cut off');
    expect(line).toContain('Count: 3');
    expect(line).not.toContain('HIGHLIGHT_');
  });
});
