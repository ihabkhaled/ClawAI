import { describe, expect, it } from 'vitest';
import {
  AUTO_ACTION_CATALOG,
  AutoActionType,
  getAutoActionCatalogEntry,
  isKnownAutoActionType,
  isPlausibleTarget,
} from '../action-catalog';

describe('AutoActionType whitelist', () => {
  it('has exactly the two known-safe, reversible action types', () => {
    expect(Object.values(AutoActionType).sort()).toEqual(
      [AutoActionType.RateLimitSourceIp, AutoActionType.DisableApiKey].sort(),
    );
  });

  it('every catalog entry declares a bounded, nonzero undo window', () => {
    for (const entry of Object.values(AUTO_ACTION_CATALOG)) {
      expect(entry.undoAfterMs).toBeGreaterThan(0);
      expect(Number.isFinite(entry.undoAfterMs)).toBe(true);
      expect(entry.undoDescription.length).toBeGreaterThan(0);
      expect(entry.description.length).toBeGreaterThan(0);
    }
  });

  it('isKnownAutoActionType rejects anything not in the enum', () => {
    expect(isKnownAutoActionType(AutoActionType.RateLimitSourceIp)).toBe(true);
    expect(isKnownAutoActionType(AutoActionType.DisableApiKey)).toBe(true);
    expect(isKnownAutoActionType('restart-container')).toBe(false);
    expect(isKnownAutoActionType('run-arbitrary-command')).toBe(false);
    expect(isKnownAutoActionType('shutdown-service')).toBe(false);
    expect(isKnownAutoActionType(undefined)).toBe(false);
    expect(isKnownAutoActionType(null)).toBe(false);
    expect(isKnownAutoActionType(123)).toBe(false);
    expect(isKnownAutoActionType({})).toBe(false);
  });

  it('getAutoActionCatalogEntry returns undefined for anything not whitelisted', () => {
    expect(getAutoActionCatalogEntry('delete-database')).toBeUndefined();
    expect(getAutoActionCatalogEntry(AutoActionType.RateLimitSourceIp)).toBeDefined();
  });

  describe('isPlausibleTarget', () => {
    it('accepts a plausible IPv4 for source-ip', () => {
      expect(isPlausibleTarget('source-ip', '203.0.113.42')).toBe(true);
    });

    it('rejects garbage, empty, or command-injection-shaped targets for source-ip', () => {
      expect(isPlausibleTarget('source-ip', '')).toBe(false);
      expect(isPlausibleTarget('source-ip', '   ')).toBe(false);
      expect(isPlausibleTarget('source-ip', 'not-an-ip')).toBe(false);
      expect(isPlausibleTarget('source-ip', '1.2.3.4; rm -rf /')).toBe(false);
      expect(isPlausibleTarget('source-ip', undefined)).toBe(false);
      expect(isPlausibleTarget('source-ip', 42)).toBe(false);
    });

    it('accepts a plausible api-key-id and rejects garbage', () => {
      expect(isPlausibleTarget('api-key-id', 'key_abc123_XYZ')).toBe(true);
      expect(isPlausibleTarget('api-key-id', '')).toBe(false);
      expect(isPlausibleTarget('api-key-id', 'has a space')).toBe(false);
      expect(isPlausibleTarget('api-key-id', 'a'.repeat(200))).toBe(false);
    });
  });
});
