import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';

describe('VideoProviderRegistryManager', () => {
  it('serves Gemini and Grok, and refuses an unknown provider such as the shut-down Sora', () => {
    const { registry } = makeVideoLimits();

    expect(registry.resolve('VIDEO_GEMINI').connector).toBe('GEMINI');
    expect(registry.resolve('VIDEO_GROK').connector).toBe('GROK');
    expect(() => registry.resolve('VIDEO_OPENAI')).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_VIDEO_PROVIDER' }),
    );
  });

  it('keeps OpenRouter video off until the admin switch is on', () => {
    expect(makeVideoLimits().registry.isEnabled('VIDEO_OPENROUTER')).toBe(false);
    expect(() => makeVideoLimits().registry.resolve('VIDEO_OPENROUTER')).toThrowError(
      expect.objectContaining({ code: 'VIDEO_PROVIDER_DISABLED' }),
    );

    const on = makeVideoLimits({ 'media.openrouterVideo.enabled': true }).registry;

    expect(on.isEnabled('VIDEO_OPENROUTER')).toBe(true);
    const { connector, client } = on.resolve('VIDEO_OPENROUTER');
    expect(connector).toBe('OPENROUTER');
    expect(client.openDownload).toBeDefined();
  });
});
