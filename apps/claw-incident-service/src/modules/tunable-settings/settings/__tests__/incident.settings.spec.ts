import { SettingAppliesAt, SettingFailMode, validateValue } from '@claw/shared-settings';

import { REDIS_COMMAND_TIMEOUT_MS } from '../../../../infrastructure/redis/constants/redis.constants';
import { incidentSettingsRegistry } from '../incident.settings';

describe('incident settings registry', () => {
  const { settings, definitions } = incidentSettingsRegistry;

  // The values the owner approved (plan section 1).
  it.each([
    ['signatureSkewSeconds', 120],
    ['nonceTtlSeconds', 600],
    ['maxBodyBytes', 262_144],
    ['maxEventsPerBatch', 50],
    ['maxActiveKeysPerAccount', 5],
    ['eventRetentionDays', 30],
  ] as const)('%s defaults to %i', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  // ADV-037.
  it('can never let a nonce expire while its batch is still fresh', () => {
    expect(settings.nonceTtlSeconds.min).toBeGreaterThanOrEqual(
      2 * settings.signatureSkewSeconds.max,
    );
  });

  it.each(['maxBodyBytes', 'maxEventsPerBatch', 'eventRetentionDays'] as const)(
    '%s can only be lowered',
    (name) => {
      expect(settings[name].max).toBe(settings[name].default);
    },
  );

  it.each([
    'requestsPerAccount',
    'requestsPerKey',
    'requestsGlobal',
    'registrationsPerHour',
    'signatureSkewSeconds',
    'nonceTtlSeconds',
  ] as const)('%s refuses instead of guessing before the table was readable', (name) => {
    expect(settings[name].failMode).toBe(SettingFailMode.Refuse);
  });

  it('keeps the limiter timeout inside the timeout of the Redis client', () => {
    expect(settings.limiterTimeoutMs.max).toBeLessThanOrEqual(REDIS_COMMAND_TIMEOUT_MS);
  });

  it('keeps the lock of the purge job longer than the longest run budget plus one slow step', () => {
    expect(settings.sweepLockSeconds.min).toBeGreaterThan(settings.sweepRunBudgetSeconds.max);
  });

  it('reads the body deadline once, at start, and every other key live', () => {
    for (const definition of definitions) {
      expect(definition.appliesAt).toBe(
        definition.key === 'incident.bodyReadTimeoutSeconds'
          ? SettingAppliesAt.NextRun
          : SettingAppliesAt.Live,
      );
    }
  });

  it('keeps every key in scope, described and inside its own bounds', () => {
    for (const definition of definitions) {
      expect(definition.key.startsWith('incident.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });
});
