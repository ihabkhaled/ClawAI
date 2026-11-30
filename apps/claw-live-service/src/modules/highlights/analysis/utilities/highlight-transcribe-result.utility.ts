import { randomUUID } from 'node:crypto';

import { baseLanguage } from '../../../../common/utilities/language.utility';
import type { HighlightPause } from '../../contracts/types/highlight-speech.types';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import type { TranscribeReply } from '../../../processing/types/processing.types';
import {
  HIGHLIGHT_SEGMENT_MAX_CHARS,
  HIGHLIGHT_STT_COST_PREFIX,
  HIGHLIGHT_SUNG_LINE_MARK,
} from '../constants/highlight-analysis.constants';
import { stripHighlightClockStamps } from './highlight-clock-stamp.utility';
import type {
  HighlightAudioChunk,
  HighlightTranscribeUnitResult,
} from '../types/highlight-analysis.types';

/**
 * A speech-to-text answer as it may be stored: the words cleaned (speech is untrusted), the
 * language, and what the call cost the platform. An unknown cost stays unknown, never zero.
 */
export function toHighlightTranscribeResult(
  jobId: string,
  chunk: HighlightAudioChunk,
  reply: TranscribeReply,
  latencyMs: number,
  pauses: HighlightPause[] | null,
): HighlightTranscribeUnitResult {
  const text = reply.noSpeech
    ? ''
    : stripHighlightClockStamps(cleanHighlightText(reply.text, HIGHLIGHT_SEGMENT_MAX_CHARS));
  return {
    seq: chunk.seq,
    startMs: chunk.startMs,
    endMs: chunk.endMs,
    text,
    language: baseLanguage(reply.language),
    isLyric: text.startsWith(HIGHLIGHT_SUNG_LINE_MARK),
    pauses,
    cost: {
      key: `${HIGHLIGHT_STT_COST_PREFIX}:${jobId}:${String(chunk.seq)}:${randomUUID()}`,
      provider: reply.provider.slice(0, 64),
      model: reply.model?.slice(0, 200) ?? null,
      costMicroUsd: reply.costKnown ? String(reply.costMicroUsd) : null,
      seconds: Math.max(0, Math.ceil(reply.durationSeconds)),
      latencyMs: Math.max(0, Math.round(latencyMs)),
    },
  };
}
