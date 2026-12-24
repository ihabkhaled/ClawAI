import { beforeEach, describe, expect, it, vi } from 'vitest';

import { synthesizeLyria } from '../gemini-lyria.adapter';
import { buildLyriaPrompt } from '../../utilities/lyria-prompt.utility';

const http = vi.hoisted(() => ({ httpGet: vi.fn(), httpPost: vi.fn() }));

vi.mock('@common/utilities', () => http);

const gemini = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKey: 'g-key',
};

const reply = (bytes: Buffer): unknown => ({
  steps: [{ type: 'model_output', content: [{ type: 'audio', data: bytes.toString('base64') }] }],
});

describe('buildLyriaPrompt', () => {
  it('returns the trimmed prompt when no option is set', () => {
    expect(buildLyriaPrompt('  Calm piano  ', {})).toBe('Calm piano');
  });

  it('adds the style on its own line with spaces collapsed', () => {
    expect(buildLyriaPrompt('Calm piano', { style: '  lo-fi \n  jazz ' })).toBe(
      'Calm piano\nStyle: lo-fi jazz',
    );
  });

  it('ignores an empty style', () => {
    expect(buildLyriaPrompt('Calm piano', { style: '   ' })).toBe('Calm piano');
  });

  it('adds the instrumental instruction only when true', () => {
    expect(buildLyriaPrompt('Song', { instrumental: true })).toContain('no vocals');
    expect(buildLyriaPrompt('Song', { instrumental: false })).toBe('Song');
  });
});

describe('Gemini Lyria 4 request', () => {
  beforeEach(() => vi.clearAllMocks());

  it('sends style and instrumental inside the input and no length field', async () => {
    http.httpPost.mockResolvedValue(reply(Buffer.from('ID3-mp3-bytes')));

    const result = await synthesizeLyria(gemini, {
      model: 'models/lyria-4',
      prompt: 'Warm intro',
      voice: '',
      format: 'mp3',
      style: 'cinematic',
      instrumental: true,
    });

    const body = http.httpPost.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(body.model).toBe('lyria-4');
    expect(String(body.input)).toContain('Style: cinematic');
    expect(String(body.input)).toContain('no vocals');
    expect(Object.keys(body)).toEqual(['model', 'input']);
    expect(result.mimeType).toBe('audio/mpeg');
    expect(result.durationSeconds).toBeNull();
  });

  it('asks lyria-4 for wav when the format is wav', async () => {
    http.httpPost.mockResolvedValue(reply(Buffer.from('RIFF....WAVEdata')));

    const result = await synthesizeLyria(gemini, {
      model: 'lyria-4',
      prompt: 'Epic',
      voice: '',
      format: 'wav',
    });

    expect(http.httpPost.mock.calls[0]?.[1]).toMatchObject({ response_format: { type: 'audio' } });
    expect(result.mimeType).toBe('audio/wav');
  });
});
