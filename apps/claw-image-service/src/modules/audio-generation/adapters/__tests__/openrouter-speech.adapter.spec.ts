import { vi } from 'vitest';

import { AudioFailureCode } from '../../../../common/enums';
import { synthesizeOpenRouterSpeech } from '../openrouter-speech.adapter';
import { splitSpeechText } from '../../utilities/openrouter-speech-text.utility';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const config = { baseUrl: 'https://openrouter.ai/api/v1/', apiKey: 'or-key' };
const req = (prompt: string, voice = 'v1', model = 'elevenlabs/eleven-v4-turbo') => ({
  model,
  prompt,
  voice,
  format: 'mp3',
});

describe('splitSpeechText', () => {
  it('keeps short text whole and cuts long text at sentence ends', () => {
    expect(splitSpeechText('Hi there.', 50)).toEqual(['Hi there.']);
    expect(splitSpeechText('One two. Three four. Five six.', 20)).toEqual([
      'One two.',
      'Three four.',
      'Five six.',
    ]);
  });

  it('splits an over-long sentence at a space and returns nothing for blank text', () => {
    const chunks = splitSpeechText('aaaa bbbb cccc dddd', 10);
    expect(chunks.every((c) => c.length <= 10)).toBe(true);
    expect(chunks.join(' ')).toBe('aaaa bbbb cccc dddd');
    expect(splitSpeechText('   ', 10)).toEqual([]);
  });

  it('cuts at Arabic question marks', () => {
    expect(splitSpeechText('كيف حالك؟ انا بخير.', 12)).toHaveLength(2);
  });
});

describe('OpenRouter speech adapter', () => {
  beforeEach(() => vi.clearAllMocks());

  it('posts mp3 to /audio/speech with the bearer key', async () => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1, 2, 3]).buffer);
    const result = await synthesizeOpenRouterSpeech(config, req('Hello.'));
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.bytes.length).toBe(3);
    const [url, body, cfg] = http.httpPost.mock.calls[0] ?? [];
    expect(url).toBe('https://openrouter.ai/api/v1/audio/speech');
    expect(body).toEqual({
      model: 'elevenlabs/eleven-v4-turbo',
      input: 'Hello.',
      voice: 'v1',
      response_format: 'mp3',
    });
    expect(cfg.headers).toEqual({ Authorization: 'Bearer or-key' });
  });

  it('omits an empty voice and sends speed only when not 1', async () => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
    await synthesizeOpenRouterSpeech(config, req('Hi.', ' '), { speed: 1.1 });
    const body = http.httpPost.mock.calls[0]?.[1];
    expect(body).not.toHaveProperty('voice');
    expect(body).toMatchObject({ speed: 1.1 });
  });

  it('makes one call per piece and joins the audio', async () => {
    http.httpPost
      .mockResolvedValueOnce(Uint8Array.from([1]).buffer)
      .mockResolvedValueOnce(Uint8Array.from([2]).buffer);
    const result = await synthesizeOpenRouterSpeech(config, req('One two. Three four.'), {
      maxCharacters: 11,
    });
    expect(http.httpPost).toHaveBeenCalledTimes(2);
    expect([...result.bytes]).toEqual([1, 2]);
  });

  it('refuses an empty file and empty text', async () => {
    http.httpPost.mockResolvedValue(new ArrayBuffer(0));
    await expect(synthesizeOpenRouterSpeech(config, req('x.'))).rejects.toMatchObject({
      code: AudioFailureCode.NO_AUDIO_RETURNED,
    });
    await expect(synthesizeOpenRouterSpeech(config, req(' '))).rejects.toMatchObject({
      code: AudioFailureCode.CONTENT_REJECTED,
    });
  });

  it.each([
    [402, AudioFailureCode.PROVIDER_CREDITS_DEPLETED],
    [429, AudioFailureCode.PROVIDER_QUOTA_EXCEEDED],
    [401, AudioFailureCode.PROVIDER_AUTH_FAILED],
    [404, AudioFailureCode.MODEL_UNAVAILABLE],
    [502, AudioFailureCode.PROVIDER_UNAVAILABLE],
    [400, AudioFailureCode.PROVIDER_REJECTED],
  ])('maps a %i answer to the right code', async (status, code) => {
    http.httpPost.mockRejectedValueOnce({ response: { status, data: {} }, message: 'no' });
    await expect(synthesizeOpenRouterSpeech(config, req('Hi.'))).rejects.toMatchObject({ code });
  });
});
