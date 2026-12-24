import { ConnectSettingsManager } from '../connect-settings.manager';

const manager = (rows: Array<{ key: string; value: unknown }>) =>
  new ConnectSettingsManager({ findByKeys: vi.fn().mockResolvedValue(rows) } as never);

describe('ConnectSettingsManager', () => {
  it('reads the old constants of the connect flow as the seeded defaults', async () => {
    expect(await manager([]).load()).toEqual({
      autoSuggest: true,
      requestTtlMs: 600_000,
      maxPlatformsPerTurn: 3,
      maxCandidates: 80,
      waitPollMs: 1000,
      catalogCacheMs: 60_000,
      clientTiming: {
        pollFastMs: 2000,
        pollSlowMs: 5000,
        pollFastWindowMs: 180_000,
        pollMaxMs: 660_000,
        lingerMs: 4000,
        closeDelayMs: 1500,
      },
    });
  });

  it('takes what an admin set, in range', async () => {
    const settings = await manager([
      { key: 'connections.waitPollMs', value: 400 },
      { key: 'connections.catalogCacheMs', value: 5000 },
      { key: 'connections.pollFastMs', value: 1000 },
      { key: 'connections.lingerMs', value: 2500 },
    ]).load();

    expect(settings.waitPollMs).toBe(400);
    expect(settings.catalogCacheMs).toBe(5000);
    expect(settings.clientTiming).toMatchObject({ pollFastMs: 1000, lingerMs: 2500 });
  });

  it('reads a stored value outside its range as the default, never as a number nobody chose', async () => {
    const settings = await manager([
      { key: 'connections.waitPollMs', value: 5 },
      { key: 'connections.pollMaxMs', value: 99_999_999 },
      { key: 'connections.closeDelayMs', value: 'soon' },
    ]).load();

    expect(settings.waitPollMs).toBe(1000);
    expect(settings.clientTiming.pollMaxMs).toBe(660_000);
    expect(settings.clientTiming.closeDelayMs).toBe(1500);
  });
});
