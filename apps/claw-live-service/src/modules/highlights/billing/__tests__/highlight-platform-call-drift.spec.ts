// The estimate prices the platform-paid calls of the quality wave at sizes and counts kept in the contract.
// This spec ties each to the code that makes the call, so a change there that the quote does not know of
// fails here instead of making the approved estimate too low.
import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_OBSERVE_SYSTEM_PROMPT } from '../../analysis/constants/highlight-observe-prompt.constants';
import {
  HIGHLIGHT_OBSERVE_BRIEF_MAX_CHARS,
  HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_OBSERVE_NOTE_MAX_CHARS,
  HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST,
  HIGHLIGHT_OBSERVE_SPEECH_MAX_CHARS,
  HIGHLIGHT_STT_PIECE_MAX_MS,
} from '../../analysis/constants/highlight-analysis.constants';
import { maxHighlightClipPieces } from '../../analysis/utilities/highlight-clip-speech-plan.utility';
import {
  HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS,
  HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS,
} from '../../copy/constants/highlight-clip-research.constants';
import { HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT } from '../../copy/constants/highlight-clip-research-prompt.constants';
import {
  HIGHLIGHT_CAPTION_CORRECTION_ATTEMPTS,
  HIGHLIGHT_CAPTION_CORRECTION_BATCH,
  HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
} from '../../render/constants/highlight-caption-correction.constants';
import {
  HIGHLIGHT_AUDIO_TOKENS_PER_SECOND,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_ATTEMPTS,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_LINES,
  HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CAPTION_LINE_SECONDS,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS,
  HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_OBSERVE_CALL_SHEETS,
  HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS,
  HIGHLIGHT_REHEAR_PIECE_SECONDS,
  HIGHLIGHT_SWEEP_SECONDS_PER_SHEET,
  HIGHLIGHT_SWEEP_SECONDS_PER_SHEET_BEFORE,
} from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_CLIP_MAX_MS_CEILING,
  HIGHLIGHT_CLIP_MIN_MS_FLOOR,
} from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB,
  HIGHLIGHT_RESEARCH_SEARCHES_PER_JOB,
} from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN } from '../../contracts/constants/highlight-token-quota.constants';
import {
  highlightCaptionCorrectionBatches,
  highlightClipRehearCalls,
  highlightClipResearchCount,
  highlightExtraSweepRequests,
} from '../../contracts/utilities/highlight-platform-calls.utility';
import { HIGHLIGHT_SWEEP_SHEET_LAYOUT } from '../../media/constants/highlight-ffmpeg.constants';
import { HIGHLIGHT_RESEARCH_MAX_QUERIES } from '../../research/constants/highlight-research.constants';
import { HIGHLIGHT_SEARCHES_PER_JOB_CEILING } from '../../policy/constants/highlight-policy-schema.constants';

describe('the estimate prices the clip research call as the copy stage makes it', () => {
  it('uses the stage’s own prompt and reply bounds, and a prompt that holds its fixed text', () => {
    expect(HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS).toBe(
      HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS,
    );
    expect(HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_OUTPUT_TOKENS).toBe(
      HIGHLIGHT_CLIP_RESEARCH_OUTPUT_TOKENS,
    );
    expect(HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT.length).toBeLessThan(
      HIGHLIGHT_CLIP_RESEARCH_CALL_MAX_PROMPT_CHARS,
    );
  });

  it('counts a research unit for every selected clip, none dropped below the ceiling', () => {
    for (let clips = 0; clips <= HIGHLIGHT_CLIP_COUNT_CEILING; clips += 1) {
      expect(highlightClipResearchCount(clips)).toBe(clips);
    }
  });
});

describe('the estimate prices the caption correction as RENDER makes it', () => {
  it('uses the same batch of lines and the same number of tries', () => {
    expect(HIGHLIGHT_CAPTION_CORRECTION_CALL_LINES).toBe(HIGHLIGHT_CAPTION_CORRECTION_BATCH);
    expect(HIGHLIGHT_CAPTION_CORRECTION_CALL_ATTEMPTS).toBe(HIGHLIGHT_CAPTION_CORRECTION_ATTEMPTS);
    expect(HIGHLIGHT_CAPTION_CORRECTION_CALL_MAX_OUTPUT_TOKENS).toBeLessThanOrEqual(
      HIGHLIGHT_CAPTION_CORRECTION_MAX_OUTPUT_TOKENS,
    );
  });

  it('counts a second batch exactly when a clip passes 60 lines', () => {
    const secondsFor = (lines: number): number => lines * HIGHLIGHT_CAPTION_LINE_SECONDS * 1000;
    expect(highlightCaptionCorrectionBatches(secondsFor(60))).toBe(1);
    expect(highlightCaptionCorrectionBatches(secondsFor(61))).toBe(2);
    expect(highlightCaptionCorrectionBatches(HIGHLIGHT_CLIP_MIN_MS_FLOOR)).toBe(1);
    expect(highlightCaptionCorrectionBatches(HIGHLIGHT_CLIP_MAX_MS_CEILING)).toBe(2);
  });
});

describe('the estimate prices a clip heard again as the speech route allows', () => {
  it('sizes a call for the largest piece, at the audio rate chat sizes native audio with', () => {
    const pieceSeconds = HIGHLIGHT_STT_PIECE_MAX_MS / 1000;
    const contextTokens = Math.ceil(600 / HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN);
    const tokens = pieceSeconds * HIGHLIGHT_AUDIO_TOKENS_PER_SECOND + contextTokens;
    expect(HIGHLIGHT_REHEAR_CALL_MAX_PROMPT_CHARS).toBeGreaterThanOrEqual(
      tokens * HIGHLIGHT_TOKEN_CHARS_PER_PROMPT_TOKEN,
    );
    expect(HIGHLIGHT_REHEAR_PIECE_SECONDS).toBeLessThan(pieceSeconds);
  });

  it('never counts more calls than the gateway lets one clip make, for any clip length', () => {
    for (let ms = HIGHLIGHT_CLIP_MIN_MS_FLOOR; ms <= HIGHLIGHT_CLIP_MAX_MS_CEILING; ms += 1_000) {
      expect(highlightClipRehearCalls(ms)).toBeLessThanOrEqual(maxHighlightClipPieces(ms));
    }
    expect(highlightClipRehearCalls(60_000)).toBe(8);
    expect(highlightClipRehearCalls(HIGHLIGHT_CLIP_MAX_MS_CEILING)).toBe(23);
  });
});

describe('the estimate prices the added sweep as SCAN writes and OBSERVE views it', () => {
  const { columns, rows, fps } = HIGHLIGHT_SWEEP_SHEET_LAYOUT;

  it('takes the sheet length from the sweep layout, and the old one as half the rate', () => {
    expect(HIGHLIGHT_SWEEP_SECONDS_PER_SHEET).toBe((columns * rows) / fps);
    expect(HIGHLIGHT_SWEEP_SECONDS_PER_SHEET_BEFORE).toBe(HIGHLIGHT_SWEEP_SECONDS_PER_SHEET * 2);
  });

  it('prices OBSERVE’s own request: its sheet count, reply bound and a prompt that holds its parts', () => {
    expect(HIGHLIGHT_OBSERVE_CALL_SHEETS).toBe(HIGHLIGHT_OBSERVE_SHEETS_PER_REQUEST);
    expect(HIGHLIGHT_OBSERVE_CALL_MAX_OUTPUT_TOKENS).toBe(HIGHLIGHT_OBSERVE_MAX_OUTPUT_TOKENS);
    const parts =
      HIGHLIGHT_OBSERVE_SYSTEM_PROMPT.length +
      HIGHLIGHT_OBSERVE_SPEECH_MAX_CHARS +
      HIGHLIGHT_OBSERVE_BRIEF_MAX_CHARS +
      HIGHLIGHT_OBSERVE_NOTE_MAX_CHARS;
    expect(HIGHLIGHT_OBSERVE_CALL_MAX_PROMPT_CHARS).toBeGreaterThanOrEqual(parts);
  });

  it('counts the sheets the doubled sweep added, 8 to a request, none for a source with no length', () => {
    // 5,914 s: 740 sheets now, 370 before; 370 added; 47 requests.
    expect(highlightExtraSweepRequests(5_914_000)).toBe(47);
    expect(highlightExtraSweepRequests(0)).toBe(0);
    // 16 s is one sheet before and two now: one added sheet, one request.
    expect(highlightExtraSweepRequests(16_000)).toBe(1);
    // A source under 8 s is one sheet either way: nothing added.
    expect(highlightExtraSweepRequests(7_000)).toBe(0);
  });
});

describe('the job’s search ceiling leaves room for the research and one search for every clip', () => {
  it('holds RESEARCH’s own queries plus a search for each clip a job can have', () => {
    expect(HIGHLIGHT_RESEARCH_SEARCHES_PER_JOB).toBe(HIGHLIGHT_RESEARCH_MAX_QUERIES);
    expect(HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB).toBe(
      HIGHLIGHT_RESEARCH_MAX_QUERIES + HIGHLIGHT_CLIP_COUNT_CEILING,
    );
    expect(HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB).toBe(58);
    // The policy editor still accepts it: the default is under the setting's own ceiling.
    expect(HIGHLIGHT_DEFAULT_SEARCHES_PER_JOB).toBeLessThanOrEqual(
      HIGHLIGHT_SEARCHES_PER_JOB_CEILING,
    );
  });
});
