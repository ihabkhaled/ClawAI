import { describe, expect, it } from 'vitest';

import { isMediaAdapterProvider, mediaPriceConnector } from '../media-price-connector.utility';

describe('mediaPriceConnector', () => {
  it.each([
    ['VIDEO_GEMINI', 'GEMINI'],
    ['VIDEO_GROK', 'GROK'],
    ['VIDEO_OPENROUTER', 'OPENROUTER'],
    ['IMAGE_OPENAI', 'OPENAI'],
    ['IMAGE_GEMINI', 'GEMINI'],
    ['IMAGE_GROK', 'GROK'],
    ['AUDIO_XAI', 'GROK'],
  ])('prices %s under %s', (adapter, connector) => {
    expect(mediaPriceConnector(adapter)).toBe(connector);
    expect(isMediaAdapterProvider(adapter)).toBe(true);
  });

  it.each([
    'IMAGE_LOCAL',
    'IMAGE_LOCAL_COMFYUI',
    'AUDIO_AUTO',
    'VIDEO_ACME',
    'GEMINI',
    'video_grok',
  ])('leaves %s as it is', (provider) => {
    expect(mediaPriceConnector(provider)).toBe(provider);
    expect(isMediaAdapterProvider(provider)).toBe(false);
  });
});
