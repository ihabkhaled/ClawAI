import { describe, expect, it } from 'vitest';
import { InMemoryFailBanClient, SelfAdminAuthGuard } from '../self-fail2ban';

describe('InMemoryFailBanClient', () => {
  it('is not banned before any ban call', async () => {
    const client = new InMemoryFailBanClient();
    expect(await client.isBanned('1.2.3.4')).toBe(false);
  });

  it('is banned for the given duration, then auto-expires', async () => {
    let now = 0;
    const client = new InMemoryFailBanClient(() => now);
    await client.ban('1.2.3.4', 1_000, 'test');
    expect(await client.isBanned('1.2.3.4')).toBe(true);

    now = 999;
    expect(await client.isBanned('1.2.3.4')).toBe(true);

    now = 1_000;
    expect(await client.isBanned('1.2.3.4')).toBe(false);
  });

  it('unban lifts a ban immediately', async () => {
    const client = new InMemoryFailBanClient();
    await client.ban('1.2.3.4', 60_000, 'test');
    await client.unban('1.2.3.4');
    expect(await client.isBanned('1.2.3.4')).toBe(false);
  });
});

describe('SelfAdminAuthGuard', () => {
  it('does not ban before the failure threshold is reached', async () => {
    const failBanClient = new InMemoryFailBanClient();
    const guard = new SelfAdminAuthGuard(failBanClient, {
      failureThreshold: 3,
      failureWindowMs: 60_000,
      banDurationMs: 300_000,
    });

    expect(await guard.recordFailedAuth('1.2.3.4')).toBe(false);
    expect(await guard.recordFailedAuth('1.2.3.4')).toBe(false);
    expect(await guard.isBanned('1.2.3.4')).toBe(false);
  });

  it('bans the source IP once the failure threshold is reached within the window', async () => {
    const failBanClient = new InMemoryFailBanClient();
    const guard = new SelfAdminAuthGuard(failBanClient, {
      failureThreshold: 3,
      failureWindowMs: 60_000,
      banDurationMs: 300_000,
    });

    await guard.recordFailedAuth('1.2.3.4');
    await guard.recordFailedAuth('1.2.3.4');
    const triggeredBan = await guard.recordFailedAuth('1.2.3.4');

    expect(triggeredBan).toBe(true);
    expect(await guard.isBanned('1.2.3.4')).toBe(true);
    expect(failBanClient.getBanReason('1.2.3.4')).toMatch(/3 failed admin-API auth attempts/);
  });

  it('resets the failure count on a successful auth', async () => {
    const failBanClient = new InMemoryFailBanClient();
    const guard = new SelfAdminAuthGuard(failBanClient, {
      failureThreshold: 3,
      failureWindowMs: 60_000,
      banDurationMs: 300_000,
    });

    await guard.recordFailedAuth('1.2.3.4');
    await guard.recordFailedAuth('1.2.3.4');
    guard.recordSuccessfulAuth('1.2.3.4');
    await guard.recordFailedAuth('1.2.3.4');
    await guard.recordFailedAuth('1.2.3.4');

    expect(await guard.isBanned('1.2.3.4')).toBe(false);
  });

  it('resets the count once the failure window elapses', async () => {
    let now = 0;
    const failBanClient = new InMemoryFailBanClient(() => now);
    const windowedGuard = new SelfAdminAuthGuard(failBanClient, {
      failureThreshold: 3,
      failureWindowMs: 1_000,
      banDurationMs: 300_000,
      now: () => now,
    });

    await windowedGuard.recordFailedAuth('5.6.7.8');
    now = 2_000;
    await windowedGuard.recordFailedAuth('5.6.7.8');
    await windowedGuard.recordFailedAuth('5.6.7.8');

    expect(await windowedGuard.isBanned('5.6.7.8')).toBe(false);
  });

  it('tracks each source IP independently', async () => {
    const failBanClient = new InMemoryFailBanClient();
    const guard = new SelfAdminAuthGuard(failBanClient, {
      failureThreshold: 2,
      failureWindowMs: 60_000,
      banDurationMs: 300_000,
    });

    await guard.recordFailedAuth('1.1.1.1');
    await guard.recordFailedAuth('1.1.1.1');
    expect(await guard.isBanned('1.1.1.1')).toBe(true);
    expect(await guard.isBanned('2.2.2.2')).toBe(false);
  });
});
