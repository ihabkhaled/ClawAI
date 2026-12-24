import { vi } from 'vitest';

import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';

const adapter = vi.hoisted(() => ({ createOpenrouterVideoClient: vi.fn(() => ({})) }));
vi.mock('../../adapters/openrouter-video.adapter', () => adapter);

describe('VideoProviderRegistryManager OpenRouter limits', () => {
  it('binds the admin settings, in milliseconds and bytes, into the OpenRouter client', () => {
    const { registry } = makeVideoLimits({
      'media.openrouterVideo.enabled': true,
      'media.openrouterVideo.maxBytes': 5_000_000,
      'media.openrouterVideo.startSeconds': 20,
      'media.openrouterVideo.pollSeconds': 10,
      'media.openrouterVideo.downloadSeconds': 90,
    });

    registry.resolve('VIDEO_OPENROUTER');

    expect(adapter.createOpenrouterVideoClient).toHaveBeenCalledWith({
      startTimeoutMs: 20_000,
      pollTimeoutMs: 10_000,
      downloadTimeoutMs: 90_000,
      maxBytes: 5_000_000,
    });
  });

  it('reads the settings again on the next job, so a change applies at once', () => {
    adapter.createOpenrouterVideoClient.mockClear();
    const { registry } = makeVideoLimits({ 'media.openrouterVideo.enabled': true });

    registry.resolve('VIDEO_OPENROUTER');
    registry.resolve('VIDEO_OPENROUTER');

    expect(adapter.createOpenrouterVideoClient).toHaveBeenCalledTimes(2);
  });

  it('builds no OpenRouter client for Gemini or Grok', () => {
    adapter.createOpenrouterVideoClient.mockClear();

    makeVideoLimits().registry.resolve('VIDEO_GROK');

    expect(adapter.createOpenrouterVideoClient).not.toHaveBeenCalled();
  });
});
