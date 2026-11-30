// 2026-11-30: the adapter kept four usage fields and dropped Gemini's AUDIO prompt count, so a
// transcription was settled at the TEXT input rate (gemini-2.5-flash-lite: audio is $0.30 per
// million and was charged as $0.10). These run Gemini's own usageMetadata through the real adapter
// into what each settlement actually receives.

import { type ModelCostRates } from '@claw/shared-types';
import type * as SharedUtilities from '@claw/shared-utilities';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TranscriptionMeterManager } from '../../managers/transcription-meter.manager';
import { estimateChunkCostMicroUsd } from '../../utilities/transcribe-chunk-cost.utility';

const httpPost = vi.fn();

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedUtilities>()),
  httpPost: (...args: unknown[]) => httpPost(...args),
}));

const { transcribeWithGemini } = await import('../gemini-transcription.adapter');

const AUDIO_TOKENS = 1_000_000;
const TEXT_TOKENS = 128;

const geminiAnswer = (extra: Record<string, unknown> = {}) => ({
  candidates: [{ content: { parts: [{ text: 'hello' }] }, finishReason: 'STOP' }],
  usageMetadata: {
    promptTokenCount: AUDIO_TOKENS + TEXT_TOKENS,
    candidatesTokenCount: 10,
    promptTokensDetails: [
      { modality: 'TEXT', tokenCount: TEXT_TOKENS },
      { modality: 'AUDIO', tokenCount: AUDIO_TOKENS },
    ],
    ...extra,
  },
});

const transcribe = () =>
  transcribeWithGemini(
    'https://generativelanguage.googleapis.com/v1beta',
    'api-key-1',
    'YmFzZTY0',
    'audio/wav',
    'gemini-2.5-flash-lite',
  );

/** gemini-2.5-flash-lite: text $0.10, audio $0.30 per million input tokens. */
const RATES = {
  inputPerMillionMicroUsd: 100_000,
  audioInputPerMillionMicroUsd: 300_000,
  outputPerMillionMicroUsd: 0,
  cachedInputPerMillionMicroUsd: null,
  cacheWritePerMillionMicroUsd: null,
  reasoningPerMillionMicroUsd: null,
} as ModelCostRates;

describe('Gemini transcription settles audio tokens as audio', () => {
  beforeEach(() => {
    httpPost.mockReset();
  });

  it('keeps the AUDIO prompt count Google reported', async () => {
    httpPost.mockResolvedValue(geminiAnswer());

    const result = await transcribe();

    expect(result.usage).toMatchObject({
      promptTokens: AUDIO_TOKENS + TEXT_TOKENS,
      audioPromptTokens: AUDIO_TOKENS,
    });
  });

  it('hands that count to the PAYG finalize', async () => {
    httpPost.mockResolvedValue(geminiAnswer());
    const finalize = vi.fn().mockResolvedValue(undefined);
    const meter = new TranscriptionMeterManager({ finalize } as never);

    await meter.finalize(
      {
        hold: { metered: true, reservationId: 'r-1' },
        provider: 'GEMINI',
        requestId: 'transcription:f:GEMINI',
        reservedPromptTokens: 999,
        reservedAudioSeconds: 30,
      } as never,
      await transcribe(),
    );

    expect(finalize.mock.calls[0]?.[1]).toMatchObject({ audioPromptTokens: AUDIO_TOKENS });
  });

  it('prices the platform-paid cost at the audio rate', async () => {
    httpPost.mockResolvedValue(geminiAnswer());

    const cost = estimateChunkCostMicroUsd(
      { provider: 'GEMINI', sizeBytes: 1000, measuredSeconds: 30, result: await transcribe() },
      RATES,
    );

    // 1,000,000 audio tokens at 300,000 per million, 128 text tokens at 100,000 per million.
    // Dropping the audio count gives 100,013.
    expect(cost).toBe(300_013);
  });

  it('forwards the cached audio count when Google reports one', async () => {
    httpPost.mockResolvedValue(
      geminiAnswer({
        cachedContentTokenCount: 400,
        cacheTokensDetails: [{ modality: 'AUDIO', tokenCount: 300 }],
      }),
    );

    const result = await transcribe();

    expect(result.usage).toMatchObject({ cachedPromptTokens: 400, cachedAudioPromptTokens: 300 });
  });

  it('sends no audio field when Google reports no breakdown', async () => {
    httpPost.mockResolvedValue({
      candidates: [{ content: { parts: [{ text: 'hello' }] } }],
      usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 5 },
    });

    const result = await transcribe();

    expect(Object.keys(result.usage ?? {})).toEqual([
      'promptTokens',
      'completionTokens',
      'cachedPromptTokens',
      'reasoningTokens',
    ]);
  });
});
