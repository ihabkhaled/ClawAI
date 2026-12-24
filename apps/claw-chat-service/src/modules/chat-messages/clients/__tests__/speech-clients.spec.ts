import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { SpeechProvider } from '../../../../common/enums';
import { SpeechProviderError } from '../../../../common/errors';
import { httpPostBinary, httpRequest } from '../../../../common/utilities';
import type * as CommonUtilities from '../../../../common/utilities';
import { SpeechConnectorClient } from '../speech-connector.client';
import { SpeechFileStoreClient } from '../speech-file-store.client';
import { SpeechPreferencesClient } from '../speech-preferences.client';
import { SpeechProviderClient } from '../speech-provider.client';
import { TtsVoiceCandidatesClient } from '../tts-voice-candidates.client';

// Multimodal batch 9 — the four "Read aloud" clients against mocked HTTP.

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<typeof CommonUtilities>()),
  httpRequest: vi.fn(),
  httpPostBinary: vi.fn(),
}));
const request = vi.mocked(httpRequest);
const postBinary = vi.mocked(httpPostBinary);

const GEMINI = {
  provider: SpeechProvider.GEMINI,
  model: 'gemini-2.5-flash-preview-tts',
  timeoutMs: 60_000,
  maxTokens: 16_384,
};
const OPENAI = { provider: SpeechProvider.OPENAI, model: 'tts-1', timeoutMs: 60_000, maxTokens: 1 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    AUTH_SERVICE_URL: 'http://auth.test',
    ROUTING_SERVICE_URL: 'http://routing.test',
    CONNECTOR_SERVICE_URL: 'http://connector.test',
    FILE_SERVICE_URL: 'http://file.test',
    INTER_SERVICE_AUTH_TOKEN: 't'.repeat(40),
  } as never);
});

/** A finished WAV as Gemini 3.8 TTS sends it: `fmt `, `data`, then a C2PA chunk. */
const finishedWav = (dataBytes: number): Buffer => {
  const chunk = (id: string, body: Buffer): Buffer => {
    const head = Buffer.alloc(8);
    head.write(id, 0, 'ascii');
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
  };
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0);
  fmt.writeUInt16LE(1, 2);
  fmt.writeUInt32LE(24_000, 4);
  fmt.writeUInt32LE(48_000, 8);
  fmt.writeUInt16LE(2, 12);
  fmt.writeUInt16LE(16, 14);
  const body = Buffer.concat([
    Buffer.from('WAVE', 'ascii'),
    chunk('fmt ', fmt),
    chunk('data', Buffer.alloc(dataBytes, 1)),
    chunk('C2PA', Buffer.alloc(64, 2)),
  ]);
  return chunk('RIFF', body);
};

describe('SpeechProviderClient', () => {
  it('Gemini: sends AUDIO modality with the granted ceiling, wraps PCM in WAV, reads usage', async () => {
    const pcm = Buffer.from([1, 2, 3, 4]);
    request.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: pcm.toString('base64'),
                  },
                },
              ],
            },
          },
        ],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 300 },
      },
    } as never);

    const audio = await new SpeechProviderClient().synthesize({
      candidate: GEMINI,
      text: 'Hello.',
      voice: 'Puck',
      apiKey: 'g-key',
      maxOutputTokens: 777,
    });

    expect(audio.mimeType).toBe('audio/wav');
    expect(audio.bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(audio.bytes.readUInt32LE(24)).toBe(24_000);
    expect(audio.bytes.subarray(44)).toEqual(pcm);
    expect(audio.usage).toEqual({ promptTokens: 12, completionTokens: 300 });
    const call = request.mock.calls[0]?.[0];
    expect(call?.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
    );
    expect(call?.headers).toEqual({ 'x-goog-api-key': 'g-key' });
    expect(call?.body).toMatchObject({
      contents: [{ parts: [{ text: 'Hello.' }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        maxOutputTokens: 777,
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
      },
    });
  });

  it('Gemini: a finished WAV (3.8 TTS) is passed through, never wrapped twice', async () => {
    const wav = finishedWav(8);
    request.mockResolvedValue({
      ok: true,
      status: 200,
      data: {
        candidates: [
          {
            content: {
              parts: [{ inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }],
            },
          },
        ],
      },
    } as never);

    const audio = await new SpeechProviderClient().synthesize({
      candidate: GEMINI,
      text: 'Hello.',
      voice: 'Kore',
      apiKey: 'g-key',
      maxOutputTokens: 100,
    });

    expect(audio.mimeType).toBe('audio/wav');
    expect(audio.bytes.equals(wav)).toBe(true);
  });

  it('Gemini: a non-2xx answer is a SpeechProviderError carrying the status', async () => {
    request.mockResolvedValue({
      ok: false,
      status: 400,
      data: { error: { message: 'x' } },
    } as never);
    const error: unknown = await new SpeechProviderClient()
      .synthesize({
        candidate: GEMINI,
        text: 'Hi.',
        voice: 'alloy',
        apiKey: 'k',
        maxOutputTokens: 10,
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SpeechProviderError);
    expect((error as SpeechProviderError).status).toBe(400);
    expect((error as SpeechProviderError).timedOut).toBe(false);
  });

  it('Gemini: a 429 RESOURCE_EXHAUSTED is a rate limit carrying RetryInfo.retryDelay', async () => {
    request.mockResolvedValue({
      ok: false,
      status: 429,
      data: {
        error: {
          status: 'RESOURCE_EXHAUSTED',
          details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '7s' }],
        },
      },
    } as never);
    const error: unknown = await new SpeechProviderClient()
      .synthesize({
        candidate: GEMINI,
        text: 'Hi.',
        voice: 'alloy',
        apiKey: 'k',
        maxOutputTokens: 10,
      })
      .catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 429, rateLimited: true, retryAfterMs: 7_000 });
  });

  it('OpenAI: a 429 rate limit honours Retry-After; an exhausted quota is a plain failure', async () => {
    const call = async (): Promise<unknown> =>
      new SpeechProviderClient()
        .synthesize({
          candidate: OPENAI,
          text: 'Hi.',
          voice: 'alloy',
          apiKey: 'k',
          maxOutputTokens: 1,
        })
        .catch((caught: unknown) => caught);
    postBinary.mockResolvedValue({
      ok: false,
      status: 429,
      body: Buffer.from('{"error":{"code":"rate_limit_exceeded"}}'),
      retryAfter: '2',
    });
    expect(await call()).toMatchObject({ rateLimited: true, retryAfterMs: 2_000 });
    postBinary.mockResolvedValue({
      ok: false,
      status: 429,
      body: Buffer.from('{"error":{"code":"insufficient_quota"}}'),
    });
    expect(await call()).toMatchObject({ status: 429, rateLimited: false, retryAfterMs: null });
  });

  it('OpenAI: posts to /audio/speech and returns the MP3 bytes with no usage', async () => {
    postBinary.mockResolvedValue({ ok: true, status: 200, body: Buffer.from('ID3mp3') });
    const audio = await new SpeechProviderClient().synthesize({
      candidate: OPENAI,
      text: 'Hello.',
      voice: 'nova',
      apiKey: 'o-key',
      maxOutputTokens: 1,
    });
    expect(audio).toEqual({ bytes: Buffer.from('ID3mp3'), mimeType: 'audio/mpeg', usage: null });
    expect(postBinary).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.openai.com/v1/audio/speech',
        headers: { Authorization: 'Bearer o-key' },
        body: { model: 'tts-1', input: 'Hello.', voice: 'nova', response_format: 'mp3' },
      }),
    );
  });

  it('OpenAI: a configured connector base URL wins over the default host', async () => {
    postBinary.mockResolvedValue({ ok: true, status: 200, body: Buffer.from('ID3mp3') });
    await new SpeechProviderClient().synthesize({
      candidate: OPENAI,
      text: 'Hello.',
      voice: 'nova',
      apiKey: 'o-key',
      baseUrl: 'https://proxy.example.com/openai/v1/',
      maxOutputTokens: 1,
    });
    const call = postBinary.mock.calls[0]?.[0];
    expect(call?.url).toBe('https://proxy.example.com/openai/v1/audio/speech');
    expect([...(call?.allowedHosts ?? [])]).toEqual(['proxy.example.com']);
  });

  it('Gemini: a connector base URL on the /openai compat path speaks the native API above it', async () => {
    request.mockResolvedValue({ ok: false, status: 500, data: {} } as never);
    await expect(
      new SpeechProviderClient().synthesize({
        candidate: GEMINI,
        text: 'Hello.',
        voice: 'Puck',
        apiKey: 'g-key',
        baseUrl: 'https://gemini-gw.example.com/v1beta/openai',
        maxOutputTokens: 10,
      }),
    ).rejects.toBeInstanceOf(SpeechProviderError);
    const call = request.mock.calls[0]?.[0];
    expect(call?.url).toBe(
      'https://gemini-gw.example.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent',
    );
    expect([...(call?.allowedHosts ?? [])]).toEqual(['gemini-gw.example.com']);
  });

  it("OpenRouter: logs the vendor's own words without the key or the text", async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const error = { message: 'voice is required, o-key sk-or-v1-abcdefghijkl : Secret words.' };
    postBinary.mockResolvedValue({
      ok: false,
      status: 400,
      body: Buffer.from(JSON.stringify({ error })),
      retryAfter: null,
    });
    await expect(
      new SpeechProviderClient().synthesize({
        candidate: {
          ...OPENAI,
          provider: SpeechProvider.OPENROUTER,
          model: 'elevenlabs/eleven-v4',
        },
        text: 'Secret words.',
        voice: 'sarah',
        apiKey: 'o-key',
        maxOutputTokens: 1,
      }),
    ).rejects.toMatchObject({ status: 400 });
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain('voice is required');
    expect(line).not.toContain('o-key');
    expect(line).not.toContain('sk-or-v1');
    expect(line).not.toContain('Secret words');
    warn.mockRestore();
  });

  it('OpenAI: a deadline becomes a timed-out SpeechProviderError', async () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    postBinary.mockRejectedValue(abort);
    const error: unknown = await new SpeechProviderClient()
      .synthesize({
        candidate: OPENAI,
        text: 'Hi.',
        voice: 'alloy',
        apiKey: 'k',
        maxOutputTokens: 1,
      })
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SpeechProviderError);
    expect((error as SpeechProviderError).timedOut).toBe(true);
  });

  it('OpenAI: an error status or empty body never passes as audio', async () => {
    postBinary.mockResolvedValue({ ok: false, status: 429, body: Buffer.from('{"error":{}}') });
    await expect(
      new SpeechProviderClient().synthesize({
        candidate: OPENAI,
        text: 'Hi.',
        voice: 'alloy',
        apiKey: 'k',
        maxOutputTokens: 1,
      }),
    ).rejects.toMatchObject({ status: 429 });
    postBinary.mockResolvedValue({ ok: true, status: 200, body: Buffer.alloc(0) });
    await expect(
      new SpeechProviderClient().synthesize({
        candidate: OPENAI,
        text: 'Hi.',
        voice: 'alloy',
        apiKey: 'k',
        maxOutputTokens: 1,
      }),
    ).rejects.toBeInstanceOf(SpeechProviderError);
  });
});

describe('TtsVoiceCandidatesClient', () => {
  const LIST = [
    { provider: 'GEMINI', modelAlias: 'gemini-2.5-flash-preview-tts', timeoutMs: 1, maxTokens: 1 },
  ];

  it('reads the TTS_VOICE role with the service token and caches it for a minute', async () => {
    request.mockResolvedValue({ ok: true, status: 200, data: LIST } as never);
    const client = new TtsVoiceCandidatesClient();
    let now = 0;
    await expect(client.resolve(() => now)).resolves.toEqual(LIST);
    now = 30_000;
    await client.resolve(() => now);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://routing.test/api/v1/internal/assistant-models/TTS_VOICE/candidates',
        headers: { Authorization: `Service ${'t'.repeat(40)}` },
      }),
    );
  });

  it('keeps the last list through an outage and is empty when never reached', async () => {
    const client = new TtsVoiceCandidatesClient();
    let now = 0;
    request.mockResolvedValueOnce({ ok: true, status: 200, data: LIST } as never);
    await client.resolve(() => now);
    now = 120_000;
    request.mockRejectedValueOnce(new Error('fetch failed'));
    await expect(client.resolve(() => now)).resolves.toEqual(LIST);
    request.mockRejectedValue(new Error('fetch failed'));
    await expect(new TtsVoiceCandidatesClient().resolve()).resolves.toEqual([]);
  });
});

describe('SpeechPreferencesClient', () => {
  it('reads the saved voice from auth-service with the service token', async () => {
    request.mockResolvedValue({ ok: true, status: 200, data: { ttsVoice: 'Puck' } } as never);
    await expect(new SpeechPreferencesClient().voiceFor('user 1')).resolves.toEqual({
      voice: 'Puck',
      available: true,
    });
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://auth.test/api/v1/internal/users/user%201/speech-preferences',
        headers: { Authorization: `Service ${'t'.repeat(40)}` },
      }),
    );
  });

  it('reads no voice, and a voice outside the catalog, as the defaults', async () => {
    request.mockResolvedValueOnce({ ok: true, status: 200, data: { ttsVoice: null } } as never);
    await expect(new SpeechPreferencesClient().voiceFor('u')).resolves.toEqual({
      voice: null,
      available: true,
    });
    request.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { ttsVoice: 'Retired' },
    } as never);
    await expect(new SpeechPreferencesClient().voiceFor('u')).resolves.toEqual({
      voice: null,
      available: true,
    });
  });

  it('an error status or an outage is unavailable, never a throw', async () => {
    request.mockResolvedValueOnce({ ok: false, status: 503, data: {} } as never);
    await expect(new SpeechPreferencesClient().voiceFor('u')).resolves.toEqual({
      voice: null,
      available: false,
    });
    request.mockRejectedValueOnce(new Error('fetch failed'));
    await expect(new SpeechPreferencesClient().voiceFor('u')).resolves.toEqual({
      voice: null,
      available: false,
    });
  });
});

describe('SpeechConnectorClient', () => {
  it('returns a trimmed key, or null for a blank, missing or failed answer', async () => {
    const client = new SpeechConnectorClient();
    request.mockResolvedValueOnce({ ok: true, status: 200, data: { apiKey: ' k1 ' } } as never);
    await expect(client.resolveApiKey(SpeechProvider.OPENAI)).resolves.toBe('k1');
    request.mockResolvedValueOnce({ ok: true, status: 200, data: { apiKey: '  ' } } as never);
    await expect(client.resolveApiKey(SpeechProvider.OPENAI)).resolves.toBeNull();
    request.mockResolvedValueOnce({ ok: false, status: 404, data: {} } as never);
    await expect(client.resolveApiKey(SpeechProvider.OPENAI)).resolves.toBeNull();
    request.mockRejectedValueOnce(new Error('down'));
    await expect(client.resolveApiKey(SpeechProvider.OPENAI)).resolves.toBeNull();
  });

  it('returns the configured base URL with the key; a blank base URL is null', async () => {
    const client = new SpeechConnectorClient();
    request.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { apiKey: 'k1', baseUrl: ' https://proxy.example.com/v1 ' },
    } as never);
    await expect(client.resolveCredentials(SpeechProvider.OPENAI)).resolves.toEqual({
      apiKey: 'k1',
      baseUrl: 'https://proxy.example.com/v1',
    });
    request.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { apiKey: 'k1', baseUrl: '  ' },
    } as never);
    await expect(client.resolveCredentials(SpeechProvider.OPENAI)).resolves.toEqual({
      apiKey: 'k1',
      baseUrl: null,
    });
    request.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: { baseUrl: 'https://x' },
    } as never);
    await expect(client.resolveCredentials(SpeechProvider.OPENAI)).resolves.toBeNull();
  });

  it('caches only the configured yes/no, never the key, for a minute', async () => {
    const client = new SpeechConnectorClient();
    request.mockResolvedValue({ ok: true, status: 200, data: { apiKey: 'k' } } as never);
    let now = 0;
    await expect(client.isConfigured(SpeechProvider.GEMINI, () => now)).resolves.toBe(true);
    now = 30_000;
    await client.isConfigured(SpeechProvider.GEMINI, () => now);
    expect(request).toHaveBeenCalledTimes(1);
    await client.resolveApiKey(SpeechProvider.GEMINI);
    expect(request).toHaveBeenCalledTimes(2);
  });
});

describe('SpeechFileStoreClient', () => {
  it('stores base64 audio for the named owner and returns the file id', async () => {
    request.mockResolvedValue({ ok: true, status: 201, data: { fileId: 'f1' } } as never);
    await expect(
      new SpeechFileStoreClient().store({
        userId: 'u1',
        filename: 'reply-m1.wav',
        mimeType: 'audio/wav',
        bytes: Buffer.from('RIFF'),
        transcript: 'Hi.',
        timeoutMs: 7_000,
      }),
    ).resolves.toBe('f1');
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://file.test/api/v1/internal/files/store-generated-audio',
        method: 'POST',
        body: {
          userId: 'u1',
          filename: 'reply-m1.wav',
          mimeType: 'audio/wav',
          base64Data: Buffer.from('RIFF').toString('base64'),
          transcript: 'Hi.',
        },
        // The caller's slice of the request deadline, not a fixed constant.
        timeoutMs: 7_000,
      }),
    );
  });

  it('a refused store is a 502 TTS_FAILED', async () => {
    request.mockResolvedValue({ ok: false, status: 400, data: {} } as never);
    await expect(
      new SpeechFileStoreClient().store({
        userId: 'u1',
        filename: 'x.wav',
        mimeType: 'audio/wav',
        bytes: Buffer.from('x'),
        transcript: '',
        timeoutMs: 10_000,
      }),
    ).rejects.toMatchObject({ status: 502 });
  });

  // After a PAID synthesis: a store that runs out of time is the service's own
  // TTS_FAILED 504, and an unreachable file-service its 502, never a raw error.
  it.each([
    ['times out', Object.assign(new Error('aborted'), { name: 'AbortError' }), 504],
    ['is unreachable', new Error('ECONNREFUSED'), 502],
  ])('a store that %s is a mapped TTS_FAILED', async (_label, failure, status) => {
    request.mockRejectedValue(failure as never);
    const error: unknown = await new SpeechFileStoreClient()
      .store({
        userId: 'u1',
        filename: 'x.wav',
        mimeType: 'audio/wav',
        bytes: Buffer.from('x'),
        transcript: '',
        timeoutMs: 10_000,
      })
      .then(
        () => null,
        (caught: unknown) => caught,
      );
    expect(error).toMatchObject({ status });
    expect(JSON.stringify(error)).toContain('TTS_FAILED');
  });

  it('exists: true on 200, false on 404, null when file-service cannot say', async () => {
    const client = new SpeechFileStoreClient();
    request.mockResolvedValueOnce({ ok: true, status: 200, data: {} } as never);
    await expect(client.exists('f1', 'u1')).resolves.toBe(true);
    request.mockResolvedValueOnce({ ok: false, status: 404, data: {} } as never);
    await expect(client.exists('f1', 'u1')).resolves.toBe(false);
    request.mockResolvedValueOnce({ ok: false, status: 500, data: {} } as never);
    await expect(client.exists('f1', 'u1')).resolves.toBeNull();
    request.mockRejectedValueOnce(new Error('down'));
    await expect(client.exists('f1', 'u1')).resolves.toBeNull();
    expect(request.mock.calls[0]?.[0].url).toBe(
      'http://file.test/api/v1/internal/files/f1/ingestion-state?userId=u1',
    );
  });
});

describe('LOCAL speech (ADR-128)', () => {
  const LOCAL = {
    provider: SpeechProvider.LOCAL,
    model: 'speaches-ai/Kokoro-82M-v1.0-ONNX',
    timeoutMs: 60_000,
    maxTokens: 1,
  };

  const withLocalBase = (base: string): void => {
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      AUTH_SERVICE_URL: 'http://auth.test',
      ROUTING_SERVICE_URL: 'http://routing.test',
      CONNECTOR_SERVICE_URL: 'http://connector.test',
      FILE_SERVICE_URL: 'http://file.test',
      INTER_SERVICE_AUTH_TOKEN: 't'.repeat(40),
      LOCAL_SPEECH_BASE_URL: base,
    } as never);
  };

  it('synthesizes through the OpenAI path against the container base URL', async () => {
    postBinary.mockResolvedValue({ ok: true, status: 200, body: Buffer.from('ID3mp3') });
    const audio = await new SpeechProviderClient().synthesize({
      candidate: LOCAL,
      text: 'Hello.',
      voice: 'af_heart',
      apiKey: 'local',
      baseUrl: 'http://speech:8000/v1',
      maxOutputTokens: 1,
    });
    expect(audio.mimeType).toBe('audio/mpeg');
    const call = postBinary.mock.calls[0]?.[0];
    expect(call?.url).toBe('http://speech:8000/v1/audio/speech');
    expect(call?.body).toEqual({
      model: 'speaches-ai/Kokoro-82M-v1.0-ONNX',
      input: 'Hello.',
      voice: 'af_heart',
      response_format: 'mp3',
    });
    expect([...(call?.allowedHosts ?? [])]).toEqual(['speech:8000']);
  });

  it('resolveCredentials returns synthetic credentials without asking connector-service', async () => {
    withLocalBase('http://speech:8000');
    await expect(
      new SpeechConnectorClient().resolveCredentials(SpeechProvider.LOCAL),
    ).resolves.toEqual({
      apiKey: 'local',
      baseUrl: 'http://speech:8000/v1',
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('resolveCredentials is null when the base URL is blank', async () => {
    withLocalBase('');
    await expect(
      new SpeechConnectorClient().resolveCredentials(SpeechProvider.LOCAL),
    ).resolves.toBeNull();
  });

  it('isConfigured is true only while the container answers /health', async () => {
    withLocalBase('http://speech:8000');
    request.mockResolvedValueOnce({ ok: true, status: 200, data: 'OK' } as never);
    await expect(
      new SpeechConnectorClient().isConfigured(SpeechProvider.LOCAL, () => 0),
    ).resolves.toBe(true);
    expect(request.mock.calls[0]?.[0]).toMatchObject({ url: 'http://speech:8000/health' });

    request.mockResolvedValueOnce({ ok: false, status: 503, data: '' } as never);
    await expect(
      new SpeechConnectorClient().isConfigured(SpeechProvider.LOCAL, () => 0),
    ).resolves.toBe(false);

    request.mockRejectedValueOnce(new Error('ENOTFOUND speech'));
    await expect(
      new SpeechConnectorClient().isConfigured(SpeechProvider.LOCAL, () => 0),
    ).resolves.toBe(false);
  });

  it('isConfigured is false with no probe when the base URL is blank', async () => {
    withLocalBase('');
    await expect(
      new SpeechConnectorClient().isConfigured(SpeechProvider.LOCAL, () => 0),
    ).resolves.toBe(false);
    expect(request).not.toHaveBeenCalled();
  });
});
