import { meteredVideoModelKey, videoPriceKey } from '../video-price-key.utility';

describe('videoPriceKey with a size', () => {
  it('appends the height to the bare model id', () => {
    expect(videoPriceKey('gemini-omni-1.2-flash', 720)).toBe('gemini-omni-1.2-flash@720p');
    expect(videoPriceKey('models/gemini-omni-1.2-flash', 1080)).toBe('gemini-omni-1.2-flash@1080p');
  });

  it('is the bare id when no height is given', () => {
    expect(videoPriceKey(' grok-imagine-video-1.5 ')).toBe('grok-imagine-video-1.5');
  });
});

describe('meteredVideoModelKey by size', () => {
  it.each([
    [360, 'gemini-omni-1.2-flash@360p'],
    [720, 'gemini-omni-1.2-flash@720p'],
    [1080, 'gemini-omni-1.2-flash@1080p'],
    [2160, 'gemini-omni-1.2-flash@2160p'],
  ])('meters Omni 1.2 at %ip on its own row', (height, key) => {
    expect(meteredVideoModelKey('gemini-omni-1.2-flash', height)).toBe(key);
    expect(meteredVideoModelKey('models/gemini-omni-1.2-flash', height)).toBe(key);
  });

  it('meters an Omni size nobody priced, or no size, on the dearest row', () => {
    expect(meteredVideoModelKey('gemini-omni-1.2-flash', 480)).toBe('gemini-omni-1.2-flash@2160p');
    expect(meteredVideoModelKey('gemini-omni-1.2-flash')).toBe('gemini-omni-1.2-flash@2160p');
    expect(meteredVideoModelKey('gemini-omni-1.2-flash', Number.NaN)).toBe(
      'gemini-omni-1.2-flash@2160p',
    );
  });

  it('meters Grok video on the size it is sent at', () => {
    expect(meteredVideoModelKey('grok-imagine-video', 480)).toBe('grok-imagine-video@480p');
    expect(meteredVideoModelKey('grok-imagine-video-1.5', 1080)).toBe(
      'grok-imagine-video-1.5@1080p',
    );
    expect(meteredVideoModelKey('grok-imagine-video-1.5-lite', 720)).toBe(
      'grok-imagine-video-1.5-lite@720p',
    );
  });

  it('meters a Grok video with no size on its bare row, which is the 720p price', () => {
    expect(meteredVideoModelKey('grok-imagine-video')).toBe('grok-imagine-video');
    expect(meteredVideoModelKey('grok-imagine-video-1.5')).toBe('grok-imagine-video-1.5');
    expect(meteredVideoModelKey('grok-imagine-video-1.5-lite')).toBe('grok-imagine-video-1.5-lite');
  });

  it('meters a Grok size without a row on the dearest row of that model', () => {
    expect(meteredVideoModelKey('grok-imagine-video', 1080)).toBe('grok-imagine-video@720p');
    expect(meteredVideoModelKey('grok-imagine-video-1.5-lite', 2160)).toBe(
      'grok-imagine-video-1.5-lite@1080p',
    );
  });

  it('keeps Omni 1.1 and Veo as they were, whatever the height', () => {
    expect(meteredVideoModelKey('gemini-omni-1.1-flash', 1080)).toBe('gemini-omni-1.1-flash');
    expect(meteredVideoModelKey('veo-3.1-fast-generate-preview', 720)).toBe(
      'veo-3.1-fast-generate-preview',
    );
  });

  it('leaves an unknown model unchanged so the wallet refuses it', () => {
    expect(meteredVideoModelKey('sora-2', 720)).toBe('sora-2');
  });
});
