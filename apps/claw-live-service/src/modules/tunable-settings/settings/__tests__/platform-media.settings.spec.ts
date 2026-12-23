import { platformMediaSettings } from '../platform-media.settings';

describe('platform-media settings', () => {
  it('keeps the owner defaults of 2026-12-22: on, short and small, one job at a time', () => {
    const defaults = Object.fromEntries(
      Object.values(platformMediaSettings.settings).map(({ key, default: value }) => [
        key.replace('platform-media.', ''),
        value,
      ]),
    );
    expect(defaults).toEqual({
      enabled: true,
      mp3Enabled: true,
      m4aEnabled: true,
      mp4Enabled: true,
      maxVideoSeconds: 60,
      maxAudioSeconds: 300,
      maxVideoBytes: 25 * 1024 * 1024,
      maxAudioBytes: 15 * 1024 * 1024,
      maxVideoHeight: 720,
      concurrency: 1,
      timeoutMs: 120_000,
      perUserPerDay: 20,
    });
  });
});
