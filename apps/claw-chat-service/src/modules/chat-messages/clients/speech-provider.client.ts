import { Injectable, Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';

import { SpeechProvider } from '../../../common/enums';
import { SpeechProviderError } from '../../../common/errors';
import { httpPostBinary, httpRequest } from '../../../common/utilities';
import {
  GEMINI_TTS_CHANNELS,
  GEMINI_TTS_RESPONSE_MODALITY,
  OPENAI_TTS_RESPONSE_FORMAT,
  OPENROUTER_SPEECH_RESPONSE_FORMAT,
  SPEECH_MIME_MP3,
  SPEECH_MIME_WAV,
  XAI_SPEECH_AUTO_LANGUAGE,
  XAI_SPEECH_CODEC_MP3,
  XAI_SPEECH_MP3_BIT_RATE,
  XAI_SPEECH_SAMPLE_RATE,
  XAI_SPEECH_SPEED,
} from '../constants/speech.constants';
import type {
  GeminiSpeechResponse,
  SpeechProviderRequest,
  SynthesizedAudio,
} from '../types/speech.types';
import {
  geminiRetryDelayMs,
  isGeminiRateLimited,
  isOpenAiRateLimited,
  parseRetryDelayMs,
} from '../utilities/speech-rate-limit.utility';
import {
  geminiSpeechUrl,
  openAiSpeechUrl,
  openRouterSpeechUrl,
  speechProviderBaseUrl,
  xaiSpeechUrl,
} from '../utilities/speech-provider-url.utility';
import { speechVendorMessage } from '../utilities/speech-vendor-error.utility';
import { looksLikeWav, pcm16ToWav, pcmSampleRate } from '../utilities/wav-audio.utility';

/**
 * The text-to-speech adapters (multimodal batch 9; xAI and OpenRouter 2026-12-24). Each returns audio a
 * browser plays, or throws `SpeechProviderError` carrying only the status,
 * whether the deadline fired, and whether it was a rate limit (Gemini 429 /
 * RESOURCE_EXHAUSTED, OpenAI 429 that is not `insufficient_quota`) with the
 * provider's retry hint — never the text, never the key. Metering is
 * the caller's (`SpeechSynthesisManager`); this class only speaks HTTP.
 *
 * A cancelled job aborts the LOCAL request through `request.signal` (an
 * `AbortError`, reported like the deadline); the provider may still finish
 * rendering upstream — nothing here claims it stopped.
 *
 * Host: the connector's configured base URL when set (like chat completions),
 * else the provider default (`speechProviderBaseUrl`). The allowlist is
 * declared from that base, never from the finished URL.
 */
@Injectable()
export class SpeechProviderClient {
  private readonly logger = new Logger(SpeechProviderClient.name);

  async synthesize(request: SpeechProviderRequest): Promise<SynthesizedAudio> {
    switch (request.candidate.provider) {
      case SpeechProvider.GEMINI:
        return this.gemini(request);
      case SpeechProvider.GROK:
        return this.grok(request);
      case SpeechProvider.OPENROUTER:
        return this.openRouter(request);
      default:
        return this.openAi(request);
    }
  }

  /**
   * OpenAI `/audio/speech`: MP3 bytes, no usage (settled on characters sent).
   * The LOCAL container speaks the same API, so it takes this path with its own base.
   */
  private async openAi(request: SpeechProviderRequest): Promise<SynthesizedAudio> {
    const base = speechProviderBaseUrl(request.candidate.provider, request.baseUrl);
    return this.binarySpeech(request, 'OpenAI', base, openAiSpeechUrl(base), {
      model: request.candidate.model,
      input: request.text,
      voice: request.voice,
      response_format: OPENAI_TTS_RESPONSE_FORMAT,
    });
  }

  /** xAI `POST /tts` (connector GROK): MP3 bytes, no usage, settled on characters sent. */
  private async grok(request: SpeechProviderRequest): Promise<SynthesizedAudio> {
    const base = speechProviderBaseUrl(SpeechProvider.GROK, request.baseUrl);
    return this.binarySpeech(request, 'xAI', base, xaiSpeechUrl(base), {
      text: request.text,
      language: XAI_SPEECH_AUTO_LANGUAGE,
      voice_id: request.voice,
      speed: XAI_SPEECH_SPEED,
      output_format: {
        codec: XAI_SPEECH_CODEC_MP3,
        sample_rate: XAI_SPEECH_SAMPLE_RATE,
        bit_rate: XAI_SPEECH_MP3_BIT_RATE,
      },
    });
  }

  /** OpenRouter `POST /audio/speech` (`vendor/model`, e.g. ElevenLabs): MP3 bytes, no usage; no voice only for a model with no list. */
  private async openRouter(request: SpeechProviderRequest): Promise<SynthesizedAudio> {
    const base = speechProviderBaseUrl(SpeechProvider.OPENROUTER, request.baseUrl);
    return this.binarySpeech(request, 'OpenRouter', base, openRouterSpeechUrl(base), {
      model: request.candidate.model,
      input: request.text,
      ...(request.voice.length > 0 ? { voice: request.voice } : {}),
      response_format: OPENROUTER_SPEECH_RESPONSE_FORMAT,
    });
  }

  /** One JSON POST that answers with raw MP3 bytes; a 429 that is not a spent quota is a rate limit. */
  private async binarySpeech(
    request: SpeechProviderRequest,
    label: string,
    base: string,
    url: string,
    body: Record<string, unknown>,
  ): Promise<SynthesizedAudio> {
    const response = await this.guard(() =>
      httpPostBinary({
        url,
        headers: { Authorization: `Bearer ${request.apiKey}` },
        body,
        timeoutMs: request.candidate.timeoutMs,
        allowedHosts: declaredHost(base),
        signal: request.signal,
      }),
    );
    if (!response.ok) {
      const words = speechVendorMessage(response.body, [request.apiKey, request.text]);
      this.logger.warn(
        `speech: model=${request.candidate.model} voice=${request.voice} status=${String(response.status)} vendor="${words}"`,
      );
    }
    if (!response.ok && isOpenAiRateLimited(response.status, response.body)) {
      throw new SpeechProviderError(
        `${label} speech rate limited`,
        response.status,
        false,
        true,
        parseRetryDelayMs(response.retryAfter, Date.now()),
      );
    }
    if (!response.ok || response.body.length === 0) {
      throw new SpeechProviderError(`${label} speech returned no audio`, response.status, false);
    }
    return { bytes: response.body, mimeType: SPEECH_MIME_MP3, usage: null };
  }

  /** Gemini `generateContent` with AUDIO modality: WAV (3.8) or PCM + usageMetadata → WAV. */
  private async gemini(request: SpeechProviderRequest): Promise<SynthesizedAudio> {
    const base = speechProviderBaseUrl(SpeechProvider.GEMINI, request.baseUrl);
    const url = geminiSpeechUrl(base, request.candidate.model);
    const response = await this.guard(() =>
      httpRequest<GeminiSpeechResponse>({
        url,
        method: 'POST',
        headers: { 'x-goog-api-key': request.apiKey },
        body: {
          contents: [{ parts: [{ text: request.text }] }],
          generationConfig: {
            responseModalities: [GEMINI_TTS_RESPONSE_MODALITY],
            maxOutputTokens: request.maxOutputTokens,
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: request.voice } } },
          },
        },
        timeoutMs: request.candidate.timeoutMs,
        allowedHosts: declaredHost(base),
        signal: request.signal,
      }),
    );
    if (!response.ok && isGeminiRateLimited(response.status, response.data.error)) {
      throw new SpeechProviderError(
        'Gemini speech rate limited',
        response.status,
        false,
        true,
        geminiRetryDelayMs(response.data.error),
      );
    }
    const inline = response.ok
      ? response.data.candidates?.[0]?.content?.parts?.find((part) => part.inlineData?.data)
          ?.inlineData
      : undefined;
    if (inline?.data === undefined || inline.data.length === 0) {
      throw new SpeechProviderError('Gemini speech returned no audio', response.status, false);
    }
    const audio = Buffer.from(inline.data, 'base64');
    const usage = response.data.usageMetadata;
    return {
      bytes: looksLikeWav(audio)
        ? audio
        : pcm16ToWav(audio, pcmSampleRate(inline.mimeType ?? ''), GEMINI_TTS_CHANNELS),
      mimeType: SPEECH_MIME_WAV,
      usage:
        usage?.promptTokenCount === undefined || usage.candidatesTokenCount === undefined
          ? null
          : {
              promptTokens: usage.promptTokenCount,
              completionTokens: usage.candidatesTokenCount,
            },
    };
  }

  /** A network failure or the deadline becomes a `SpeechProviderError`. */
  private async guard<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error: unknown) {
      if (error instanceof SpeechProviderError) {
        throw error;
      }
      const timedOut = error instanceof Error && error.name === 'AbortError';
      throw new SpeechProviderError(
        timedOut ? 'speech provider deadline' : 'speech provider unreachable',
        null,
        timedOut,
      );
    }
  }
}
