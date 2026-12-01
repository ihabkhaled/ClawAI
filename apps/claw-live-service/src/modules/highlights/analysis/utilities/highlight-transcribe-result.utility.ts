import { randomUUID } from 'node:crypto';

import { baseLanguage } from '../../../../common/utilities/language.utility';
import type { HighlightPause } from '../../contracts/types/highlight-speech.types';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import type {
  TranscribeFailedAttempt,
  TranscribeReply,
} from '../../../processing/types/processing.types';
import {
  HIGHLIGHT_SEGMENT_MAX_CHARS,
  HIGHLIGHT_STT_BLOCKED_COST_PREFIX,
  HIGHLIGHT_STT_COST_PREFIX,
  HIGHLIGHT_STT_FAILED_COST_PREFIX,
  HIGHLIGHT_SUNG_LINE_MARK,
} from '../constants/highlight-analysis.constants';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import type {
  HighlightAudioChunk,
  HighlightSpeechCostRow,
  HighlightTranscribedPiece,
  HighlightTranscriptionOutcome,
} from '../types/highlight-analysis.types';

/**
 * The cost rows of one answer's billed calls that gave no transcript. A blocked piece's rows carry
 * its own prefix and number, which is how a retried chunk knows not to send it again.
 */
export function toHighlightFailedCostRows(
  jobId: string,
  seq: number,
  outcome: HighlightTranscriptionOutcome,
  latencyMs: number,
): HighlightSpeechCostRow[] {
  const attempts: readonly TranscribeFailedAttempt[] =
    outcome.kind === HighlightTranscriptionOutcomeKind.OK
      ? (outcome.reply.failedAttempts ?? [])
      : (outcome.failedAttempts ?? []);
  const prefix =
    outcome.kind === HighlightTranscriptionOutcomeKind.BLOCKED
      ? HIGHLIGHT_STT_BLOCKED_COST_PREFIX
      : HIGHLIGHT_STT_FAILED_COST_PREFIX;
  return attempts.map((attempt) => ({
    key: `${prefix}:${jobId}:${String(seq)}:${randomUUID()}`,
    provider: attempt.provider,
    model: attempt.model,
    costMicroUsd: attempt.costKnown ? String(attempt.costMicroUsd) : null,
    seconds: Math.max(0, Math.ceil(attempt.durationSeconds)),
    latencyMs: Math.max(0, Math.round(latencyMs)),
    succeeded: false,
    estimated: attempt.estimated ?? false,
    inputTokens: attempt.inputTokens,
    outputTokens: attempt.outputTokens,
  }));
}

/**
 * Every cost row of one answer, the transcript's included: for whoever must book an answer nobody
 * will use, because the one that asked has stopped waiting.
 */
export function toHighlightOutcomeCostRows(
  jobId: string,
  seq: number,
  outcome: HighlightTranscriptionOutcome,
  latencyMs: number,
): HighlightSpeechCostRow[] {
  const failed = toHighlightFailedCostRows(jobId, seq, outcome, latencyMs);
  if (outcome.kind !== HighlightTranscriptionOutcomeKind.OK) return failed;
  const chunk = { seq, startMs: 0, endMs: 0 };
  const heard = toHighlightTranscribeResult(jobId, chunk, outcome.reply, latencyMs, null);
  return [...failed, { ...heard.cost, succeeded: true }];
}

/**
 * A speech-to-text answer as it may be stored: the words cleaned (speech is untrusted), the
 * language, and what the call cost the platform. An unknown cost stays unknown, never zero. Fake
 * clock stamps are taken out later, counted over the whole chunk.
 */
export function toHighlightTranscribeResult(
  jobId: string,
  chunk: HighlightAudioChunk,
  reply: TranscribeReply,
  latencyMs: number,
  pauses: HighlightPause[] | null,
): HighlightTranscribedPiece {
  const text = reply.noSpeech ? '' : cleanHighlightText(reply.text, HIGHLIGHT_SEGMENT_MAX_CHARS);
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
