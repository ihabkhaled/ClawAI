import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AudioFailureCode } from '../../../../common/enums';
import { geminiSpeechClient } from '../../constants/audio-provider-clients.constants';
import { splitSpeechText } from '../../utilities/gemini-speech-text.utility';
import { parseWav } from '../../utilities/gemini-speech-wav.utility';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const gemini = { baseUrl: 'https://generativelanguage.googleapis.com/v1beta', apiKey: 'g-key' };

const finishedWav = (dataBytes: number, fill = 1): Buffer => {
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
  return chunk(
    'RIFF',
    Buffer.concat([
      Buffer.from('WAVE', 'ascii'),
      chunk('fmt ', fmt),
      chunk('data', Buffer.alloc(dataBytes, fill)),
      chunk('C2PA', Buffer.alloc(64, 2)),
    ]),
  );
};

const interactionReply = (wav: Buffer) => ({
  steps: [
    { type: 'user_input', content: [] },
    { type: 'model_output', content: [{ type: 'audio', data: wav.toString('base64') }] },
  ],
});

describe('splitSpeechText', () => {
  it('returns the text whole without a limit or when it fits', () => {
    expect(splitSpeechText('One. Two.', undefined)).toEqual(['One. Two.']);
    expect(splitSpeechText('One. Two.', 100)).toEqual(['One. Two.']);
  });

  it('packs whole sentences and joins back to the original', () => {
    const text = 'Aaaa aaaa. Bbbb bbbb! Cccc cccc? Dddd dddd.';
    const pieces = splitSpeechText(text, 25);
    expect(pieces.every((piece) => piece.length <= 25)).toBe(true);
    expect(pieces.join('')).toBe(text);
    expect(pieces[0]).toBe('Aaaa aaaa. Bbbb bbbb! ');
  });

  it('cuts Arabic and CJK sentence ends', () => {
    const text = 'مرحبا بك؟ أهلا وسهلا. 你好。再见！';
    const pieces = splitSpeechText(text, 12);
    expect(pieces.join('')).toBe(text);
    expect(pieces.length).toBeGreaterThan(1);
  });

  it('cuts a sentence longer than the limit at whitespace, then at the limit', () => {
    expect(splitSpeechText('aaa bbb ccc ddd', 8).join('')).toBe('aaa bbb ccc ddd');
    expect(splitSpeechText('aaa bbb ccc ddd', 8).every((p) => p.length <= 8)).toBe(true);
    expect(splitSpeechText('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('keeps leading punctuation, blank lines and Hindi sentence ends', () => {
    for (const text of [
      '... Hello there. Bye now.',
      'One two.\n\nThree four.',
      'नमस्ते जी। आप कैसे हैं।',
    ]) {
      expect(splitSpeechText(text, 14).join('')).toBe(text);
    }
    expect(splitSpeechText('नमस्ते जी। आप कैसे हैं।', 14)[0]).toBe('नमस्ते जी। ');
  });

  it('never splits a surrogate pair', () => {
    const pieces = splitSpeechText('\u{1F600}\u{1F600}\u{1F600}', 3);
    expect(pieces.join('')).toBe('\u{1F600}\u{1F600}\u{1F600}');
    expect(pieces.every((p) => !/[\ud800-\udbff]$/u.test(p))).toBe(true);
  });
});

describe('Gemini 3.8 speech through the Interactions endpoint', () => {
  beforeEach(() => vi.clearAllMocks());

  it('posts to /interactions with voice and style and keeps the finished WAV', async () => {
    const wav = finishedWav(96_000);
    http.httpPost.mockResolvedValue(interactionReply(wav));

    const result = await geminiSpeechClient.synthesize(gemini, {
      model: 'models/gemini-3.8-flash-tts',
      prompt: 'Good morning',
      voice: 'Kore',
      format: 'wav',
      style: ' bright ',
    } as never);

    const [url, body, config] = http.httpPost.mock.calls[0] ?? [];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect(body).toEqual({
      model: 'gemini-3.8-flash-tts',
      input: [
        {
          type: 'user_input',
          content: [
            {
              type: 'text',
              text: 'Good morning',
              annotations: [{ type: 'speech_metadata', style: 'bright' }],
            },
          ],
        },
      ],
      response_format: { type: 'audio', mime_type: 'audio/wav' },
      generation_config: { speech_config: [{ voice: 'Kore' }] },
    });
    expect(config.headers).toEqual({ 'x-goog-api-key': 'g-key' });
    expect(result.bytes.equals(wav)).toBe(true);
    expect(result.mimeType).toBe('audio/wav');
    expect(result.durationSeconds).toBe(2);
    expect(result.usage).toBeNull();
  });

  it('sends no annotation without a style', async () => {
    http.httpPost.mockResolvedValue(interactionReply(finishedWav(48_000)));

    await geminiSpeechClient.synthesize(gemini, {
      model: 'gemini-3.8-flash-lite-tts',
      prompt: 'Hi',
      voice: 'Kore',
      format: 'wav',
    });

    const [, body] = http.httpPost.mock.calls[0] ?? [];
    expect(body.input[0].content[0]).toEqual({ type: 'text', text: 'Hi' });
  });

  it('cuts long text at sentences, calls once per piece and joins one WAV', async () => {
    http.httpPost
      .mockResolvedValueOnce(interactionReply(finishedWav(48_000, 1)))
      .mockResolvedValueOnce(interactionReply(finishedWav(24_000, 2)));

    const result = await geminiSpeechClient.synthesize(gemini, {
      model: 'gemini-3.8-flash-tts',
      prompt: 'First one here. Second one here.',
      voice: 'Kore',
      format: 'wav',
      chunkCharacters: 20,
    } as never);

    expect(http.httpPost).toHaveBeenCalledTimes(2);
    const texts = http.httpPost.mock.calls.map(
      (call) =>
        (call[1] as { input: Array<{ content: Array<{ text: string }> }> }).input[0]?.content[0]
          ?.text,
    );
    expect(texts).toEqual(['First one here. ', 'Second one here.']);
    const parsed = parseWav(result.bytes);
    expect(parsed?.sampleRate).toBe(24_000);
    expect(parsed?.pcm.length).toBe(72_000);
    expect(result.durationSeconds).toBe(2);
  });

  it('fails when a reply carries no audio', async () => {
    http.httpPost.mockResolvedValue({ steps: [{ type: 'model_output', content: [] }] });

    await expect(
      geminiSpeechClient.synthesize(gemini, {
        model: 'gemini-3.8-flash-tts',
        prompt: 'x',
        voice: 'Kore',
        format: 'wav',
      }),
    ).rejects.toMatchObject({ code: AudioFailureCode.NO_AUDIO_RETURNED });
  });

  it('fails the whole job when one piece fails', async () => {
    http.httpPost
      .mockResolvedValueOnce(interactionReply(finishedWav(48_000)))
      .mockResolvedValueOnce({ steps: [] });

    await expect(
      geminiSpeechClient.synthesize(gemini, {
        model: 'gemini-3.8-flash-tts',
        prompt: 'First one here. Second one here.',
        voice: 'Kore',
        format: 'wav',
        chunkCharacters: 20,
      } as never),
    ).rejects.toMatchObject({ code: AudioFailureCode.NO_AUDIO_RETURNED });
  });
});

describe('older Gemini TTS models', () => {
  beforeEach(() => vi.clearAllMocks());

  it('still use generateContent and sum usage across pieces', async () => {
    const pcm = Buffer.alloc(48_000, 1).toString('base64');
    http.httpPost.mockResolvedValue({
      candidates: [
        { content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: pcm } }] } },
      ],
      usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 20 },
    });

    const result = await geminiSpeechClient.synthesize(gemini, {
      model: 'gemini-3.1-flash-tts-preview',
      prompt: 'First one here. Second one here.',
      voice: 'Kore',
      format: 'wav',
      chunkCharacters: 20,
    } as never);

    expect(http.httpPost.mock.calls[0]?.[0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-tts-preview:generateContent',
    );
    expect(result.usage).toEqual({ promptTokens: 10, completionTokens: 40 });
    expect(result.durationSeconds).toBe(2);
  });
});
