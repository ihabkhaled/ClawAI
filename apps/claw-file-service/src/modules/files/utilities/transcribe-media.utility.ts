import { TranscribeMediaOutcome, type TranscribeMediaRefusal } from '../../../common/enums';
import {
  LOCAL_TRANSCRIPTION_MODEL,
  LOCAL_TRANSCRIPTION_PROVIDER,
} from '../constants/transcription.constants';
import {
  type TranscribeMediaResult,
  type TranscribeMediaSegment,
  type UnansweredRecording,
} from '../types/transcribe-media.types';
import {
  type TranscriptionCapability,
  type TranscriptionProviderResult,
} from '../types/transcription.types';
import {
  estimateGeminiAudioTokens,
  estimateGeminiPromptTokens,
  estimateTranscriptOutputTokens,
} from './transcription-payg.utility';
import { openAiTranscriptionModel } from './transcription-model.utility';
import { parseTimestampedTranscript } from './video-document.utility';

function nothingSpent(durationSeconds: number): UnansweredRecording {
  return {
    segments: [],
    language: null,
    provider: null,
    model: null,
    durationSeconds,
    costMicroUsd: 0,
    costKnown: true,
  };
}

/** A recording that no provider was asked about: nothing was spent. */
export function refusedRecording(
  reason: TranscribeMediaRefusal,
  durationSeconds = 0,
): TranscribeMediaResult {
  return { ...nothingSpent(durationSeconds), outcome: TranscribeMediaOutcome.REFUSED, reason };
}

/** A silent track, found before the paid step. */
export function silentRecording(durationSeconds: number): TranscribeMediaResult {
  return {
    ...nothingSpent(durationSeconds),
    outcome: TranscribeMediaOutcome.NO_SPEECH,
    reason: null,
  };
}

/** The model the walk will really call for a candidate (OpenAI is asked for gpt-transcribe). */
export function pricedModelOf(capability: TranscriptionCapability): string {
  if (capability.provider === LOCAL_TRANSCRIPTION_PROVIDER) {
    return LOCAL_TRANSCRIPTION_MODEL;
  }
  return capability.provider === 'OPENAI' ? openAiTranscriptionModel() : capability.model;
}

/** The most one call on `seconds` of audio can be billed for: every output token granted. */
export function worstCaseCallUsage(seconds: number): TranscriptionProviderResult {
  return {
    text: '',
    durationSeconds: seconds,
    usage: {
      promptTokens: estimateGeminiPromptTokens(seconds),
      audioPromptTokens: estimateGeminiAudioTokens(seconds),
      completionTokens: estimateTranscriptOutputTokens(seconds),
      cachedPromptTokens: 0,
      reasoningTokens: 0,
    },
  };
}

/** The provider's own segments, else the `[mm:ss]` lines the instruction asked for. */
export function timedSegmentsOf(
  transcript: string,
  result: TranscriptionProviderResult,
  seconds: number,
): TranscribeMediaSegment[] {
  const own = result.segments ?? [];
  const segments = own.length > 0 ? own : parseTimestampedTranscript(transcript, seconds * 1000);
  return segments
    .filter((segment) => segment.text.trim().length > 0)
    .map((segment) => ({
      startSec: Math.max(0, Math.floor(segment.startMs / 1000)),
      text: segment.text.trim(),
    }));
}
