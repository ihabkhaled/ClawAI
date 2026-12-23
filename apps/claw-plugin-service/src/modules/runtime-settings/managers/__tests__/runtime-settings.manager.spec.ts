import { RuntimeSettingsManager } from '../runtime-settings.manager';

const manager = (rows: Array<{ key: string; value: unknown }>) =>
  new RuntimeSettingsManager({ findByKeys: vi.fn().mockResolvedValue(rows) } as never);

describe('RuntimeSettingsManager', () => {
  it('reads the seeded defaults when no row exists', async () => {
    expect(await manager([]).load()).toEqual({
      userServersEnabled: true,
      requireApproval: false,
      callTimeoutMs: 30_000,
      maxResultBytes: 262_144,
      ratePerMinute: 20,
      concurrentPerUser: 3,
      askBeforeRead: true,
    });
  });

  it('lets an admin turn the first-read question off, and reads the platform limits', async () => {
    const off = manager([{ key: 'consent.askBeforeRead', value: false }]);
    expect((await off.load()).askBeforeRead).toBe(false);
    expect(await manager([]).loadUserToolsMax()).toBe(64);
    expect(await manager([{ key: 'platforms.userToolsMax', value: 10 }]).loadUserToolsMax()).toBe(
      10,
    );
    expect(await manager([{ key: 'platforms.userToolsMax', value: 9999 }]).loadUserToolsMax()).toBe(
      64,
    );
    expect(await manager([]).loadBulkProbeMax()).toBe(25);
  });

  it('reads a malformed ask-before-read value as the safe default (on)', async () => {
    expect(
      (await manager([{ key: 'consent.askBeforeRead', value: 'no' }]).load()).askBeforeRead,
    ).toBe(true);
  });

  it('reads the values an admin set', async () => {
    const settings = await manager([
      { key: 'userServers.enabled', value: false },
      { key: 'userServers.requireApproval', value: true },
      { key: 'call.timeoutMs', value: 10_000 },
      { key: 'call.maxResultBytes', value: 4096 },
      { key: 'rate.perUserPerMinute', value: 5 },
      { key: 'rate.perUserConcurrent', value: 1 },
    ]).load();

    expect(settings).toEqual({
      userServersEnabled: false,
      requireApproval: true,
      callTimeoutMs: 10_000,
      maxResultBytes: 4096,
      ratePerMinute: 5,
      concurrentPerUser: 1,
      askBeforeRead: true,
    });
  });

  it.each([
    [
      'a number out of range',
      { key: 'call.timeoutMs', value: 99_999_999 },
      'callTimeoutMs',
      30_000,
    ],
    ['a number below the range', { key: 'rate.perUserPerMinute', value: 0 }, 'ratePerMinute', 20],
    [
      'a string where a number belongs',
      { key: 'call.maxResultBytes', value: '999999999' },
      'maxResultBytes',
      262_144,
    ],
    ['a fraction', { key: 'rate.perUserConcurrent', value: 2.5 }, 'concurrentPerUser', 3],
    ['null', { key: 'call.timeoutMs', value: null }, 'callTimeoutMs', 30_000],
  ])(
    'falls back to the default for %s, so a bad edit never widens a limit',
    async (_name, row, field, expected) => {
      const settings = await manager([row]).load();

      expect(settings[field as keyof typeof settings]).toBe(expected);
    },
  );

  it('falls back for a boolean setting holding a number', async () => {
    const settings = await manager([{ key: 'userServers.enabled', value: 0 }]).load();

    expect(settings.userServersEnabled).toBe(true);
  });
});

describe('RuntimeSettingsManager.loadLoopLimits', () => {
  it('reads the seeded loop caps when no row exists', async () => {
    expect(await manager([]).loadLoopLimits()).toEqual({ maxRounds: 5, maxCallsPerTurn: 6 });
  });

  it('reads what an admin set and ignores an out-of-range value', async () => {
    expect(
      await manager([
        { key: 'loop.maxRounds', value: 3 },
        { key: 'loop.maxCallsPerTurn', value: 9999 },
      ]).loadLoopLimits(),
    ).toEqual({ maxRounds: 3, maxCallsPerTurn: 6 });
  });
});

describe('RuntimeSettingsManager.loadOAuthDiscovery', () => {
  it('reads the seeded discovery timeout and cache time when no row exists', async () => {
    expect(await manager([]).loadOAuthDiscovery()).toEqual({ timeoutMs: 8000, cacheHours: 24 });
  });

  it('reads what an admin set and ignores an out-of-range value', async () => {
    expect(
      await manager([
        { key: 'oauth.discoveryTimeoutMs', value: 3000 },
        { key: 'oauth.discoveryCacheHours', value: 100_000 },
      ]).loadOAuthDiscovery(),
    ).toEqual({ timeoutMs: 3000, cacheHours: 24 });
  });
});

describe('RuntimeSettingsManager.loadAgentTools', () => {
  it('reads the old constants as the seeded defaults when no row exists', async () => {
    expect(await manager([]).loadAgentTools()).toEqual({
      toolsMax: 300,
      descriptionMaxChars: 300,
      labelMaxChars: 80,
      installsMax: 500,
      serversMax: 100,
    });
  });

  it('takes a change and falls back on an out-of-range value', async () => {
    expect(
      await manager([
        { key: 'agentTools.maxTools', value: 50 },
        { key: 'agentTools.descriptionMaxChars', value: 5 },
        { key: 'agentTools.installsMax', value: 100_000 },
      ]).loadAgentTools(),
    ).toEqual({
      toolsMax: 50,
      descriptionMaxChars: 300,
      labelMaxChars: 80,
      installsMax: 500,
      serversMax: 100,
    });
  });
});

describe('RuntimeSettingsManager.loadConnectionsListMax', () => {
  it('reads 500 by default, a change, and falls back above the curated cap', async () => {
    expect(await manager([]).loadConnectionsListMax()).toBe(500);
    expect(
      await manager([{ key: 'connections.listMax', value: 40 }]).loadConnectionsListMax(),
    ).toBe(40);
    expect(
      await manager([{ key: 'connections.listMax', value: 501 }]).loadConnectionsListMax(),
    ).toBe(500);
  });
});
