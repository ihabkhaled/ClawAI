import { vi } from 'vitest';

import { AudioFailureCode } from '../../../../common/enums';
import { synthesizeXaiSpeech, xaiSpeechSpeed } from '../xai-speech.adapter';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const config = { baseUrl: 'https://api.x.ai/v1/', apiKey: 'x-key' };
const base = { model: 'xai-tts', prompt: 'ازيك', voice: 'eve', format: 'mp3' };

describe('xAI speech adapter', () => {
  beforeEach(() => vi.clearAllMocks());

  it('posts language, voice, speed and mp3 format with the bearer key', async () => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1, 2, 3]).buffer);
    const result = await synthesizeXaiSpeech(config, { ...base, language: 'ar-EG', speed: 1.2 });
    const [url, body, options] = http.httpPost.mock.calls[0] as [
      string,
      Record<string, unknown>,
      { headers: Record<string, string> },
    ];
    expect(url).toBe('https://api.x.ai/v1/tts');
    expect(body).toMatchObject({
      text: 'ازيك',
      language: 'ar-EG',
      voice_id: 'eve',
      speed: 1.2,
      output_format: { codec: 'mp3' },
    });
    expect(options.headers.Authorization).toBe('Bearer x-key');
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.bytes.length).toBe(3);
  });

  it('uses auto language, the default voice and wav when asked', async () => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
    const result = await synthesizeXaiSpeech(config, { ...base, voice: ' ', format: 'wav' });
    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({
      language: 'auto',
      voice_id: 'eve',
      speed: 1,
      output_format: { codec: 'wav' },
    });
    expect(result.mimeType).toBe('audio/wav');
  });

  it('clamps speed to the documented range', () => {
    expect(xaiSpeechSpeed(0.1)).toBe(0.7);
    expect(xaiSpeechSpeed(9)).toBe(1.5);
    expect(xaiSpeechSpeed(Number.NaN)).toBe(1);
  });

  it('fails on an empty body', async () => {
    http.httpPost.mockResolvedValue(new ArrayBuffer(0));
    await expect(synthesizeXaiSpeech(config, base)).rejects.toMatchObject({
      code: AudioFailureCode.NO_AUDIO_RETURNED,
    });
  });

  it('refuses text over the vendor limit before any call', async () => {
    await expect(
      synthesizeXaiSpeech(config, { ...base, prompt: 'a'.repeat(60_001) }),
    ).rejects.toMatchObject({ code: AudioFailureCode.PROVIDER_REJECTED });
    expect(http.httpPost).not.toHaveBeenCalled();
  });
});
