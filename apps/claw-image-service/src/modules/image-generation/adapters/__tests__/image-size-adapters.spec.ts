import { type Mock, vi } from 'vitest';
import { httpPost } from '@common/utilities';

import { ImageFailureCode } from '../../../../common/enums';
import { IMAGE_FALLBACK_CHAIN } from '../../../../common/constants/image.constants';
import { generateWithGemini } from '../gemini-image.adapter';
import { editWithXai, generateWithXai } from '../xai-image.adapter';

vi.mock('@common/utilities', async () => ({
  ...(await vi.importActual('@common/utilities')),
  httpPost: vi.fn(),
}));

const mockPost = httpPost as unknown as Mock;

const GEMINI_OK = {
  candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'IMG' } }] } }],
};

function bodyOf(): Record<string, unknown> {
  return mockPost.mock.calls[0]?.[1] as Record<string, unknown>;
}

describe('image defaults', () => {
  it('no longer name a closed or closing model', () => {
    const ids = IMAGE_FALLBACK_CHAIN.map((rung) => rung.model);
    expect(ids).not.toContain('gpt-image-1');
    expect(ids).not.toContain('gemini-2.5-flash-image');
    expect(ids).not.toContain('chatgpt-image-latest');
  });
});

describe('generateWithGemini options', () => {
  beforeEach(() => {
    mockPost.mockReset();
  });

  it('sends imageConfig and several references', async () => {
    mockPost.mockResolvedValue(GEMINI_OK);
    await generateWithGemini(
      'https://g.test/v1beta',
      'k',
      'p',
      'gemini-nano-banana-2.1',
      undefined,
      undefined,
      {
        width: 1080,
        height: 1920,
        references: [
          { base64: 'A', mimeType: 'image/png' },
          { base64: 'B', mimeType: 'image/jpeg' },
        ],
        intent: 'edit',
      },
    );
    const config = bodyOf()['generationConfig'] as { imageConfig?: unknown };
    expect(config.imageConfig).toEqual({ aspectRatio: '9:16', imageSize: '2K' });
    const contents = bodyOf()['contents'] as Array<{ parts: unknown[] }>;
    expect(contents[0]?.parts).toHaveLength(3);
  });

  it('refuses more than 14 references before any call', async () => {
    const references = Array.from({ length: 15 }, () => ({ base64: 'A', mimeType: 'image/png' }));
    await expect(
      generateWithGemini('https://g.test/v1beta', 'k', 'p', 'm', undefined, undefined, {
        references,
      }),
    ).rejects.toMatchObject({ code: ImageFailureCode.PROVIDER_REJECTED });
    expect(mockPost).not.toHaveBeenCalled();
  });

  it('keeps the single positional reference working', async () => {
    mockPost.mockResolvedValue(GEMINI_OK);
    await generateWithGemini('https://g.test/v1beta', 'k', 'p', 'm', 'AAA', 'image/png');
    const contents = bodyOf()['contents'] as Array<{ parts: unknown[] }>;
    expect(contents[0]?.parts).toHaveLength(2);
    expect(
      (bodyOf()['generationConfig'] as Record<string, unknown>)['imageConfig'],
    ).toBeUndefined();
  });
});

describe('generateWithXai options', () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockPost.mockResolvedValue({ data: [{ b64_json: 'IMG' }] });
  });

  it('sends ratio, resolution and the low quality for the 2.0 model', async () => {
    await generateWithXai('https://x.test/v1', 'k', 'p', 'grok-imagine-image-2.0', {
      width: 2048,
      height: 1152,
      quality: 'low',
    });
    expect(bodyOf()).toMatchObject({
      aspect_ratio: '16:9',
      resolution: '2k',
      quality: 'low',
    });
  });

  it('sends no quality above low: medium has no price row', async () => {
    await generateWithXai('https://x.test/v1', 'k', 'p', 'grok-imagine-image-2.0', {
      quality: 'high',
    });
    expect(bodyOf()).not.toHaveProperty('quality');
  });

  it('sends no quality to the other model and no size by default', async () => {
    await generateWithXai('https://x.test/v1', 'k', 'p', 'grok-imagine-image', { quality: 'low' });
    expect(bodyOf()).toEqual({
      model: 'grok-imagine-image',
      prompt: 'p',
      n: 1,
      response_format: 'b64_json',
    });
  });
});

describe('editWithXai', () => {
  beforeEach(() => {
    mockPost.mockReset();
    mockPost.mockResolvedValue({ data: [{ b64_json: 'IMG' }] });
  });

  it('posts JSON with the picture as a data URI', async () => {
    await editWithXai({
      baseUrl: 'https://x.test/v1/',
      apiKey: 'k',
      prompt: 'make it blue',
      model: 'grok-imagine-image-2.0',
      references: [{ base64: 'AAA', mimeType: 'image/png' }],
    });
    expect(mockPost.mock.calls[0]?.[0]).toBe('https://x.test/v1/images/edits');
    expect(bodyOf()).toEqual({
      model: 'grok-imagine-image-2.0',
      prompt: 'make it blue',
      image: { type: 'image_url', url: 'data:image/png;base64,AAA' },
    });
  });

  it('refuses zero or several pictures before any call', async () => {
    const base = { baseUrl: 'https://x.test/v1', apiKey: 'k', prompt: 'p', model: 'm' };
    await expect(editWithXai({ ...base, references: [] })).rejects.toMatchObject({
      code: ImageFailureCode.EDIT_UNAVAILABLE,
    });
    const ref = { base64: 'A', mimeType: 'image/png' };
    await expect(editWithXai({ ...base, references: [ref, ref] })).rejects.toMatchObject({
      code: ImageFailureCode.EDIT_UNAVAILABLE,
    });
    expect(mockPost).not.toHaveBeenCalled();
  });
});
