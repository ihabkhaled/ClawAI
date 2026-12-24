import { describe, expect, it } from 'vitest';
import { resolveOpenAiImageQuality } from '../openai-image-quality.utility';

describe('resolveOpenAiImageQuality', () => {
  it('pins gpt-image-1 to the priced tier when the caller sent nothing', () => {
    expect(resolveOpenAiImageQuality('gpt-image-1', undefined)).toBe('high');
  });

  it('pins gpt-image-1 even when the caller asked for a cheaper tier it would be billed above', () => {
    expect(resolveOpenAiImageQuality('gpt-image-1', 'low')).toBe('high');
  });

  it('is case-insensitive on the model id', () => {
    expect(resolveOpenAiImageQuality('GPT-Image-1', 'medium')).toBe('high');
  });

  it("keeps a dall-e caller's quality untouched", () => {
    expect(resolveOpenAiImageQuality('dall-e-3', 'hd')).toBe('hd');
    expect(resolveOpenAiImageQuality('dall-e-3', undefined)).toBeUndefined();
  });

  it('sends low to a 2.6 model that was asked for low, since that tier has its own price row', () => {
    expect(resolveOpenAiImageQuality('gpt-image-2.6-flare', 'low')).toBe('low');
    expect(resolveOpenAiImageQuality('GPT-Image-2.6-Sunburst', 'LOW')).toBe('low');
  });

  it('sends high to a 2.6 model for every other word: medium has no price', () => {
    expect(resolveOpenAiImageQuality('gpt-image-2.6-flare', 'medium')).toBe('high');
    expect(resolveOpenAiImageQuality('gpt-image-2.6-flare', 'hd')).toBe('high');
    expect(resolveOpenAiImageQuality('gpt-image-2.6-flare', undefined)).toBe('high');
  });

  it('never sends low to an older gpt-image id, which has no low row', () => {
    expect(resolveOpenAiImageQuality('gpt-image-1.5', 'low')).toBe('high');
  });
});
