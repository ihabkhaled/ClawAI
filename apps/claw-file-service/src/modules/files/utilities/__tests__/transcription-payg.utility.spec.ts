import { describe, expect, it } from 'vitest';
import { BillingErrorCode } from '@claw/shared-types';
import { TranscriptionCreditRefusalCode } from '../../../../common/enums';
import {
  TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE,
  TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
  TRANSCRIPTION_PAYG_MAX_AUDIO_SECONDS,
} from '../../constants/transcription-payg.constants';
import { MAX_TRANSCRIBABLE_AUDIO_BYTES } from '../../constants/transcription.constants';
import {
  estimateGeminiPromptTokens,
  estimateTranscriptOutputTokens,
  estimateWorstCaseAudioSeconds,
  isPerSecondPricedProvider,
  measuredTokenUsage,
  reportsOwnAudioLength,
  settledAudioSeconds,
  transcriptionRefusal,
  transcriptionRefusalCode,
  transcriptionReleaseReason,
  transcriptionRequestId,
} from '../transcription-payg.utility';

describe('transcription PAYG utility', () => {
  it('keys a hold per file AND per provider', () => {
    expect(transcriptionRequestId('f1', 'GEMINI')).toBe('transcription:f1:GEMINI');
    expect(transcriptionRequestId('f1', 'OPENAI')).not.toBe(transcriptionRequestId('f1', 'GEMINI'));
  });

  it('keeps the first call bare and gives every later call to that provider its own id', () => {
    expect(transcriptionRequestId('f1', 'GEMINI', undefined, 1)).toBe('transcription:f1:GEMINI');
    expect(transcriptionRequestId('f1', 'GEMINI', undefined, 2)).toBe('transcription:f1:GEMINI:2');
    expect(transcriptionRequestId('v1', 'GEMINI', 'video-audio', 3)).toBe(
      'transcription:v1:video-audio:GEMINI:3',
    );
  });

  describe('estimateWorstCaseAudioSeconds', () => {
    it('divides bytes by the 1,000 B/s floor and rounds UP', () => {
      expect(estimateWorstCaseAudioSeconds(2_048)).toBe(3);
      expect(estimateWorstCaseAudioSeconds(60_000)).toBe(60);
    });

    it('never estimates below one second', () => {
      expect(estimateWorstCaseAudioSeconds(0)).toBe(1);
      expect(estimateWorstCaseAudioSeconds(-5)).toBe(1);
    });

    it('clamps to the auth wire maximum, which the 12 MB cap exceeds', () => {
      expect(estimateWorstCaseAudioSeconds(MAX_TRANSCRIBABLE_AUDIO_BYTES)).toBe(
        TRANSCRIPTION_PAYG_MAX_AUDIO_SECONDS,
      );
    });
  });

  it('sizes a Gemini hold at 32 audio tokens/s plus the instruction', () => {
    expect(estimateGeminiPromptTokens(10)).toBe(10 * 32 + 128);
    expect(estimateTranscriptOutputTokens(10)).toBe(10 * 8 + 1_024);
  });

  describe('settledAudioSeconds', () => {
    const words = [
      { startMs: 0, endMs: 900, text: 'a' },
      { startMs: 900, endMs: 4_200, text: 'b' },
    ];

    it('rounds the provider duration up to a whole second', () => {
      expect(settledAudioSeconds({ durationSeconds: 1.2 })).toBe(2);
      expect(settledAudioSeconds({ durationSeconds: 4 }, 30)).toBe(4);
    });

    it('uses the length measured from the audio when the provider gave none', () => {
      expect(settledAudioSeconds({}, 7.2)).toBe(8);
      expect(settledAudioSeconds({ durationSeconds: 0, words }, 7)).toBe(7);
    });

    it('uses the last word end when no length was measured', () => {
      expect(settledAudioSeconds({ words })).toBe(5);
      expect(settledAudioSeconds({ durationSeconds: Number.NaN, words }, -1)).toBe(5);
    });

    it('is undefined, never a worst case, when nothing is certain', () => {
      expect(settledAudioSeconds({})).toBeUndefined();
      expect(settledAudioSeconds({ durationSeconds: -1, words: [] }, 0)).toBeUndefined();
      expect(settledAudioSeconds({ words: [{ startMs: 0, endMs: 0, text: 'a' }] })).toBeUndefined();
    });

    it('clamps a measured duration to the wire maximum', () => {
      expect(settledAudioSeconds({ durationSeconds: 99_999 })).toBe(
        TRANSCRIPTION_PAYG_MAX_AUDIO_SECONDS,
      );
    });
  });

  describe('reportsOwnAudioLength', () => {
    it('is false only for an OpenAI json-only model', () => {
      expect(reportsOwnAudioLength('OPENAI', 'gpt-transcribe')).toBe(false);
      expect(reportsOwnAudioLength('openai', 'gpt-4o-transcribe')).toBe(false);
      expect(reportsOwnAudioLength('OPENAI', 'whisper-1')).toBe(true);
      expect(reportsOwnAudioLength('GROQ', 'whisper-large-v3-turbo')).toBe(true);
      expect(reportsOwnAudioLength('GEMINI', 'gemini-transcribe-1')).toBe(true);
      expect(reportsOwnAudioLength('LOCAL', 'local')).toBe(true);
    });
  });

  describe('measuredTokenUsage', () => {
    it('uses the reported usage when present', () => {
      const usage = {
        promptTokens: 5,
        completionTokens: 6,
        cachedPromptTokens: 1,
        reasoningTokens: 2,
      };
      expect(measuredTokenUsage({ text: 'abc', usage }, 999)).toBe(usage);
    });

    it('falls back to the reserved prompt and a character-derived completion, never zero', () => {
      expect(measuredTokenUsage({ text: 'abcdefghi' }, 224)).toEqual({
        promptTokens: 224,
        // The reserved prompt minus the 128-token instruction is the audio.
        audioPromptTokens: 96,
        completionTokens: 3,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
      });
    });
  });

  it('prices OpenAI per second and everything else per token', () => {
    expect(isPerSecondPricedProvider('OPENAI')).toBe(true);
    expect(isPerSecondPricedProvider('openai')).toBe(true);
    expect(isPerSecondPricedProvider('GEMINI')).toBe(false);
  });

  it('prices Groq and the dedicated gemini-transcribe-1 per second, a Gemini chat row per token', () => {
    expect(isPerSecondPricedProvider('GROQ')).toBe(true);
    expect(isPerSecondPricedProvider('GEMINI', 'gemini-transcribe-1')).toBe(true);
    expect(isPerSecondPricedProvider('GEMINI', 'models/Gemini-Transcribe-1')).toBe(true);
    expect(isPerSecondPricedProvider('GEMINI', 'models/gemini-2.5-flash')).toBe(false);
    expect(isPerSecondPricedProvider('GEMINI', undefined)).toBe(false);
  });

  it('sizes the free LOCAL provider per second like whisper (it reports duration)', () => {
    expect(isPerSecondPricedProvider('LOCAL')).toBe(true);
  });

  describe('refusal mapping', () => {
    it('tells a user with no credit to add credit', () => {
      expect(transcriptionRefusalCode(BillingErrorCode.PAYG_CREDIT_EXHAUSTED)).toBe(
        TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT,
      );
      expect(transcriptionRefusalCode(BillingErrorCode.PAYG_PROMPT_TOO_EXPENSIVE)).toBe(
        TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT,
      );
    });

    it('never blames the wallet for a check that could not run', () => {
      expect(transcriptionRefusalCode(BillingErrorCode.PAYG_PRICING_UNAVAILABLE)).toBe(
        TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE,
      );
      expect(transcriptionRefusalCode(BillingErrorCode.PAYG_MODEL_UNPRICED)).toBe(
        TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE,
      );
    });

    it('carries a readable message per code', () => {
      expect(transcriptionRefusal(TranscriptionCreditRefusalCode.INSUFFICIENT_CREDIT).reason).toBe(
        TRANSCRIPTION_INSUFFICIENT_CREDIT_MESSAGE,
      );
      expect(
        transcriptionRefusal(TranscriptionCreditRefusalCode.CREDIT_CHECK_UNAVAILABLE).reason,
      ).toBe(TRANSCRIPTION_CREDIT_CHECK_UNAVAILABLE_MESSAGE);
    });
  });

  it('reports a timeout release as TIMEOUT and anything else as PROVIDER_ERROR', () => {
    expect(transcriptionReleaseReason({ code: 'ECONNABORTED' })).toBe('TIMEOUT');
    expect(transcriptionReleaseReason({ code: 'ETIMEDOUT' })).toBe('TIMEOUT');
    expect(transcriptionReleaseReason(new Error('boom'))).toBe('PROVIDER_ERROR');
    expect(transcriptionReleaseReason(null)).toBe('PROVIDER_ERROR');
  });
});
