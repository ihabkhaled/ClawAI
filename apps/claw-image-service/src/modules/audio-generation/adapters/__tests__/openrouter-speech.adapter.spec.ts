import { Logger } from '@nestjs/common';
import { vi } from 'vitest';

import { AudioFailureCode } from '../../../../common/enums';
import { synthesizeOpenRouterSpeech } from '../openrouter-speech.adapter';
import { splitSpeechText } from '../../utilities/openrouter-speech-text.utility';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const config = { baseUrl: 'https://openrouter.ai/api/v1/', apiKey: 'or-key' };
const req = (prompt: string, voice = 'george', model = 'elevenlabs/eleven-v4-turbo') => ({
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
      voice: 'george',
      response_format: 'mp3',
    });
    expect(cfg.headers).toEqual({ Authorization: 'Bearer or-key' });
  });

  it.each([
    ['elevenlabs/eleven-v4-turbo', ' ', 'sarah'],
    ['elevenlabs/eleven-v4-turbo', 'Puck', 'sarah'],
    ['elevenlabs/eleven-v4', 'George', 'george'],
    ['qwen/qwen-audio-3.1-tts-plus', '', 'longanhuan_v3.1'],
    ['qwen/qwen-audio-3.1-tts-plus', 'xunanchuan_v3.1', 'xunanchuan_v3.1'],
    ['x-ai/grok-voice-tts-1.0', 'rex', 'rex'],
  ])('always names a voice %s takes (picked "%s")', async (model, picked, sent) => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
    await synthesizeOpenRouterSpeech(config, req('Hi.', picked, model));
    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({ voice: sent });
  });

  it('sends no voice to a model we have no list for', async () => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
    await synthesizeOpenRouterSpeech(config, req('Hi.', 'sarah', 'qwen/qwen-audio-3.1-tts-next'));
    expect(http.httpPost.mock.calls[0]?.[1]).not.toHaveProperty('voice');
  });

  it.each([
    ['elevenlabs/eleven-v3', 1.5, 1.2],
    ['elevenlabs/eleven-v3', 0.5, 0.7],
    ['x-ai/grok-voice-tts-1.0', 2, 1.5],
    ['qwen/qwen-audio-3.1-tts-plus', 2, 2],
  ])('keeps the speed inside what %s takes (asked %s)', async (model, speed, sent) => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
    await synthesizeOpenRouterSpeech(config, { ...req('Hi.', 'sarah', model), speed });
    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({ speed: sent });
  });

  it.each(['elevenlabs/eleven-v4', 'elevenlabs/eleven-v4-turbo'])(
    'sends %s no speed and no instructions, which it does not list',
    async (model) => {
      http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
      await synthesizeOpenRouterSpeech(config, {
        ...req('Hi.', 'sarah', model),
        speed: 1.5,
        style: 'calm',
      });
      const body = http.httpPost.mock.calls[0]?.[1];
      expect(body).not.toHaveProperty('speed');
      expect(body).not.toHaveProperty('instructions');
    },
  );

  it('passes the style as instructions to a model that lists them', async () => {
    http.httpPost.mockResolvedValue(Uint8Array.from([1]).buffer);
    const model = 'qwen/qwen-audio-3.1-tts-plus';
    await synthesizeOpenRouterSpeech(config, { ...req('Hi.', '', model), style: ' calm ' });
    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({ instructions: 'calm' });
  });

  it("logs the vendor's own words from a binary error body, without secrets or the text", async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const message = `voice is required for or-key and sk-or-v1-abcdefghijkl : Secret words. ${'x'.repeat(600)}`;
    const data = Buffer.from(JSON.stringify({ error: { message, code: 400 } }));
    http.httpPost.mockRejectedValueOnce({ response: { status: 400, data }, message: 'no' });
    await expect(synthesizeOpenRouterSpeech(config, req('Secret words.'))).rejects.toMatchObject({
      code: AudioFailureCode.PROVIDER_REJECTED,
      message: expect.stringContaining('voice is required'),
    });
    const line = String(warn.mock.calls[0]?.[0]);
    expect(line).toContain('status=400');
    expect(line).toContain('voice is required');
    expect(line).not.toContain('or-key');
    expect(line).not.toContain('sk-or-v1');
    expect(line).not.toContain('Secret words');
    expect(line.length).toBeLessThan(450);
    warn.mockRestore();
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
