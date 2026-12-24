import { describe, expect, it } from 'vitest';

import {
  imageEditCapabilityOf,
  imageEditModelFor,
  imageEditProviders,
  supportsImageEdit,
  supportsImageMask,
} from '../image-edit-capability.utility';

describe('image edit capability table', () => {
  it.each([
    ['IMAGE_GEMINI', true, false],
    ['IMAGE_OPENAI', true, true],
    ['IMAGE_LOCAL', true, false],
    ['IMAGE_GROK', true, false],
    ['IMAGE_LOCAL_COMFYUI', false, false],
    ['image_openai', true, true],
    ['UNKNOWN', false, false],
  ])('%s → edit=%s mask=%s', (provider, edit, mask) => {
    expect(supportsImageEdit(provider)).toBe(edit);
    expect(supportsImageMask(provider)).toBe(mask);
  });

  it('keeps an edit-capable pick and swaps a model that cannot edit', () => {
    expect(imageEditModelFor('IMAGE_OPENAI', 'gpt-image-2.6-sunburst')).toBe(
      'gpt-image-2.6-sunburst',
    );
    expect(imageEditModelFor('IMAGE_OPENAI', 'dall-e-3')).toBe('gpt-image-2.6-flare');
    // A closed id must not carry an edit, even though it starts with `gpt-image`.
    expect(imageEditModelFor('IMAGE_OPENAI', 'gpt-image-1')).toBe('gpt-image-2.6-flare');
    expect(imageEditModelFor('IMAGE_GEMINI', 'gemini-3-pro-image')).toBe('gemini-3-pro-image');
    expect(imageEditModelFor('IMAGE_GROK', 'grok-imagine-image')).toBe('grok-imagine-image');
    // Grok edits always run on the plain model: the others have a quality field and another price.
    expect(imageEditModelFor('IMAGE_GROK', 'grok-imagine-image-2.0')).toBe('grok-imagine-image');
    expect(imageEditModelFor('IMAGE_LOCAL_COMFYUI', 'sd_v1-5')).toBeUndefined();
  });

  it('lists edit providers in preference order, and mask providers only on request', () => {
    expect(imageEditProviders().map((entry) => entry.provider)).toEqual([
      'IMAGE_GEMINI',
      'IMAGE_OPENAI',
      'IMAGE_GROK',
      'IMAGE_LOCAL',
    ]);
    expect(imageEditProviders(true).map((entry) => entry.provider)).toEqual(['IMAGE_OPENAI']);
    expect(imageEditCapabilityOf('IMAGE_LOCAL_COMFYUI')?.reference).toBe(false);
  });

  it('says how many pictures one call carries, and that no default edit model is a closed id', () => {
    expect(imageEditCapabilityOf('IMAGE_GEMINI')?.maxReferences).toBe(14);
    expect(imageEditCapabilityOf('IMAGE_OPENAI')?.maxReferences).toBe(1);
    expect(imageEditCapabilityOf('IMAGE_GROK')?.maxReferences).toBe(1);
    for (const entry of imageEditProviders()) {
      expect(entry.editModel).not.toMatch(/gpt-image-1|gemini-2\.5-flash-image|chatgpt-image/u);
    }
  });
});
