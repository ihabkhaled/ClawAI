import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  validateValue,
} from '@claw/shared-settings';

import { routingSettingsRegistry } from '../routing.settings';

describe('routing settings registry', () => {
  const { settings } = routingSettingsRegistry;

  // The behaviour must not change on deploy: every default is the number the code used before.
  it.each([
    // CB_FAILURE_THRESHOLD = 3
    ['cbFailureThreshold', 3],
    // CB_FAILURE_WINDOW_MS = 60_000
    ['cbFailureWindowMs', 60_000],
    // CB_OPEN_DURATION_MS = 60_000
    ['cbOpenDurationMs', 60_000],
    // AI_ROUTE_PLANNER_TIMEOUT_MS = 15_000
    ['plannerTimeoutMs', 15_000],
    // AI_ROUTE_PLANNER_MAX_ATTEMPTS = 2
    ['plannerMaxAttempts', 2],
    // SEMANTIC_ANALYZER_TIMEOUT_MS = 12_000
    ['semanticAnalyzerTimeoutMs', 12_000],
    // SEMANTIC_ANALYZER_MAX_ATTEMPTS = 2
    ['semanticAnalyzerMaxAttempts', 2],
    // CLOUD_ROUTER_MAX_CANDIDATES = 30
    ['cloudRouterMaxCandidates', 30],
    // SYNCED_PRICE_MAX_CHANGE_FACTOR = 20 (and 20 is also the highest the setting allows)
    ['syncedPriceMaxChangeFactor', 20],
    // The Thorough cap: 75 is the output price the mode ran with before it became a setting
    ['speedThoroughMaxOutputUsdPerMillion', 75],
    // File requests: new keys, the default is what the reader falls back to
    ['turnIntentTimeoutMs', 5_000],
    ['turnIntentAttemptTimeoutMs', 3_500],
    ['fileIntentMaxOps', 6],
    ['fileIntentMaxSources', 10],
    ['fileIntentAskConfidencePercent', 60],
    ['fileFallbackMaxChars', 160],
    ['fileFallbackMaxWords', 14],
    ['fileFallbackMaxCreateWords', 30],
    // The token lines routing classified with: $1, $6, $40 per million
    ['accessStandardFromUsdPerMillion', 1],
    ['accessPremiumFromUsdPerMillion', 6],
    ['accessUltraFromUsdPerMillion', 40],
    ['accessImagePremiumFromMicroUsd', 150_000],
    ['accessImageUltraFromMicroUsd', 500_000],
    ['accessVideoPremiumFromMicroUsd', 300_000],
    ['accessVideoUltraFromMicroUsd', 1_000_000],
    ['accessAudioPremiumFromMicroUsd', 200],
    ['accessAudioUltraFromMicroUsd', 1_000],
    ['accessSpeechPremiumFromMicroUsd', 150],
    ['accessSpeechUltraFromMicroUsd', 500],
  ] as const)('%s defaults to the value the old constant had', (name, expected) => {
    expect(settings[name].default).toBe(expected);
  });

  it('keeps every key under the routing scope with a unit, description, group and appliesAt', () => {
    expect(routingSettingsRegistry.definitions).toHaveLength(30);
    for (const definition of routingSettingsRegistry.definitions) {
      expect(definition.key.startsWith('routing.')).toBe(true);
      expect(definition.description.length).toBeGreaterThan(20);
      expect(definition.unit.length).toBeGreaterThan(0);
      expect(definition.group.length).toBeGreaterThan(0);
      expect(Object.values(SettingAppliesAt)).toContain(definition.appliesAt);
      expect(Object.values(SettingFailMode)).toContain(definition.failMode);
    }
  });

  it('pins the bounds of every key', () => {
    const bounds = Object.fromEntries(
      routingSettingsRegistry.definitions.map((definition) => [
        definition.key,
        [definition.min, definition.max],
      ]),
    );
    expect(bounds).toEqual({
      'routing.cbFailureThreshold': [1, 20],
      'routing.cbFailureWindowMs': [10_000, 600_000],
      'routing.cbOpenDurationMs': [5_000, 3_600_000],
      'routing.plannerTimeoutMs': [2_000, 60_000],
      'routing.plannerMaxAttempts': [1, 4],
      'routing.semanticAnalyzerTimeoutMs': [2_000, 60_000],
      'routing.semanticAnalyzerMaxAttempts': [1, 4],
      // 5 = a first pick plus the three fallbacks the plan gate takes (rule 51); 100 keeps the router prompt bounded.
      'routing.cloudRouterMaxCandidates': [5, 100],
      // The default IS the maximum: the setting can only make the price guard stricter (ADR-299).
      'routing.syncedPriceMaxChangeFactor': [2, 20],
      'routing.speedThoroughMaxOutputUsdPerMillion': [1, 1_000],
      'routing.accessStandardFromUsdPerMillion': [1, 10_000],
      'routing.accessPremiumFromUsdPerMillion': [1, 10_000],
      'routing.accessUltraFromUsdPerMillion': [1, 10_000],
      'routing.accessImagePremiumFromMicroUsd': [1, 1_000_000_000],
      'routing.accessImageUltraFromMicroUsd': [1, 1_000_000_000],
      'routing.accessVideoPremiumFromMicroUsd': [1, 1_000_000_000],
      'routing.accessVideoUltraFromMicroUsd': [1, 1_000_000_000],
      'routing.accessAudioPremiumFromMicroUsd': [1, 1_000_000_000],
      'routing.accessAudioUltraFromMicroUsd': [1, 1_000_000_000],
      'routing.accessSpeechPremiumFromMicroUsd': [1, 1_000_000_000],
      'routing.accessSpeechUltraFromMicroUsd': [1, 1_000_000_000],
      'routing.fileIntentEnabled': [undefined, undefined],
      'routing.turnIntentTimeoutMs': [1_000, 15_000],
      'routing.turnIntentAttemptTimeoutMs': [500, 15_000],
      'routing.fileIntentMaxOps': [1, 12],
      'routing.fileIntentMaxSources': [1, 50],
      'routing.fileIntentAskConfidencePercent': [0, 100],
      'routing.fileFallbackMaxChars': [20, 1_000],
      'routing.fileFallbackMaxWords': [1, 40],
      'routing.fileFallbackMaxCreateWords': [3, 200],
    });
  });

  it('marks the three breaker keys dangerous and the planner, analyzer and candidate-list keys caution', () => {
    for (const name of ['cbFailureThreshold', 'cbFailureWindowMs', 'cbOpenDurationMs'] as const) {
      expect(settings[name].danger).toBe(SettingDanger.Dangerous);
    }
    for (const name of [
      'plannerTimeoutMs',
      'plannerMaxAttempts',
      'semanticAnalyzerTimeoutMs',
      'semanticAnalyzerMaxAttempts',
      'cloudRouterMaxCandidates',
      'fileIntentEnabled',
      'turnIntentTimeoutMs',
      'turnIntentAttemptTimeoutMs',
      'fileIntentMaxOps',
      'fileIntentMaxSources',
      'fileIntentAskConfidencePercent',
      'fileFallbackMaxChars',
      'fileFallbackMaxWords',
      'fileFallbackMaxCreateWords',
    ] as const) {
      expect(settings[name].danger).toBe(SettingDanger.Caution);
    }
  });

  // A router that refused to plan or to trip a breaker because the registry was unreadable would stop routing.
  it('fails every key but the price guard to its default and applies it live, because each is read at the moment of use', () => {
    for (const definition of routingSettingsRegistry.definitions) {
      if (definition.key === settings.syncedPriceMaxChangeFactor.key) {
        continue;
      }
      expect(definition.failMode).toBe(SettingFailMode.Default);
      expect(definition.appliesAt).toBe(SettingAppliesAt.Live);
    }
  });

  // ADR-299: an unreadable registry must not loosen the guard on a charged rate, and the sync reads it once per run.
  it('switches file understanding on by default, so a fresh install reads short requests', () => {
    expect(settings.fileIntentEnabled.default).toBe(true);
    expect(validateValue(settings.fileIntentEnabled, false).ok).toBe(true);
    expect(validateValue(settings.fileIntentEnabled, 1).ok).toBe(false);
  });

  it('makes the synced price guard dangerous, fail closed and applied at the next sync run', () => {
    const guard = settings.syncedPriceMaxChangeFactor;
    expect(guard.danger).toBe(SettingDanger.Dangerous);
    expect(guard.failMode).toBe(SettingFailMode.Refuse);
    expect(guard.appliesAt).toBe(SettingAppliesAt.NextRun);
    expect(guard.default).toBe(guard.max);
    expect(guard.step).toBe(1);
  });

  it('can only lower the price guard: nothing above 20, nothing below 2, and no fraction', () => {
    const guard = settings.syncedPriceMaxChangeFactor;
    for (const ok of [2, 5, 19, 20]) {
      expect(validateValue(guard, ok).ok).toBe(true);
    }
    // BigInt(factor) throws on a fraction, so the type is an integer.
    for (const bad of [1, 0, -1, 21, 100, 2.5, 19.9]) {
      expect(validateValue(guard, bad).ok).toBe(false);
    }
  });

  it('keeps every default inside its own bounds', () => {
    for (const definition of routingSettingsRegistry.definitions) {
      expect(validateValue(definition, definition.default).ok).toBe(true);
    }
  });

  // The open duration may be shorter or longer than the failure window: no relation is required between them.
  it('accepts an open duration shorter than the failure window and a longer one', () => {
    expect(validateValue(settings.cbOpenDurationMs, 5_000).ok).toBe(true);
    expect(validateValue(settings.cbFailureWindowMs, 600_000).ok).toBe(true);
    expect(validateValue(settings.cbOpenDurationMs, 3_600_000).ok).toBe(true);
    expect(validateValue(settings.cbFailureWindowMs, 10_000).ok).toBe(true);
  });

  it.each([
    ['cbFailureThreshold', 1],
    ['cbFailureThreshold', 20],
    ['cbFailureWindowMs', 10_000],
    ['cbFailureWindowMs', 600_000],
    ['cbOpenDurationMs', 5_000],
    ['cbOpenDurationMs', 3_600_000],
    ['plannerTimeoutMs', 2_000],
    ['plannerTimeoutMs', 60_000],
    ['plannerMaxAttempts', 1],
    ['plannerMaxAttempts', 4],
    ['semanticAnalyzerTimeoutMs', 2_000],
    ['semanticAnalyzerTimeoutMs', 60_000],
    ['semanticAnalyzerMaxAttempts', 1],
    ['semanticAnalyzerMaxAttempts', 4],
    ['cloudRouterMaxCandidates', 5],
    ['cloudRouterMaxCandidates', 100],
    ['syncedPriceMaxChangeFactor', 2],
    ['syncedPriceMaxChangeFactor', 20],
  ] as const)('accepts %s = %i, the edge of its bounds', (name, value) => {
    expect(validateValue(settings[name], value).ok).toBe(true);
  });

  it.each([
    ['cbFailureThreshold', 0],
    ['cbFailureThreshold', 21],
    ['cbFailureWindowMs', 9_999],
    ['cbFailureWindowMs', 600_001],
    ['cbOpenDurationMs', 4_999],
    ['cbOpenDurationMs', 3_600_001],
    ['plannerTimeoutMs', 1_999],
    ['plannerTimeoutMs', 60_001],
    ['plannerMaxAttempts', 0],
    ['plannerMaxAttempts', 5],
    ['semanticAnalyzerTimeoutMs', 1_999],
    ['semanticAnalyzerTimeoutMs', 60_001],
    ['semanticAnalyzerMaxAttempts', 0],
    ['semanticAnalyzerMaxAttempts', 5],
    ['cloudRouterMaxCandidates', 4],
    ['cloudRouterMaxCandidates', 101],
    ['syncedPriceMaxChangeFactor', 1],
    ['syncedPriceMaxChangeFactor', 21],
    ['cbFailureThreshold', -1],
  ] as const)('refuses %s = %i and never clamps it', (name, value) => {
    expect(validateValue(settings[name], value).ok).toBe(false);
  });

  it('holds no key outside the keys a production reader exists for', () => {
    expect([...routingSettingsRegistry.keys()].sort()).toEqual([
      'routing.accessAudioPremiumFromMicroUsd',
      'routing.accessAudioUltraFromMicroUsd',
      'routing.accessImagePremiumFromMicroUsd',
      'routing.accessImageUltraFromMicroUsd',
      'routing.accessPremiumFromUsdPerMillion',
      'routing.accessSpeechPremiumFromMicroUsd',
      'routing.accessSpeechUltraFromMicroUsd',
      'routing.accessStandardFromUsdPerMillion',
      'routing.accessUltraFromUsdPerMillion',
      'routing.accessVideoPremiumFromMicroUsd',
      'routing.accessVideoUltraFromMicroUsd',
      'routing.cbFailureThreshold',
      'routing.cbFailureWindowMs',
      'routing.cbOpenDurationMs',
      'routing.cloudRouterMaxCandidates',
      'routing.fileFallbackMaxChars',
      'routing.fileFallbackMaxCreateWords',
      'routing.fileFallbackMaxWords',
      'routing.fileIntentAskConfidencePercent',
      'routing.fileIntentEnabled',
      'routing.fileIntentMaxOps',
      'routing.fileIntentMaxSources',
      'routing.plannerMaxAttempts',
      'routing.plannerTimeoutMs',
      'routing.semanticAnalyzerMaxAttempts',
      'routing.semanticAnalyzerTimeoutMs',
      'routing.speedThoroughMaxOutputUsdPerMillion',
      'routing.syncedPriceMaxChangeFactor',
      'routing.turnIntentAttemptTimeoutMs',
      'routing.turnIntentTimeoutMs',
    ]);
  });
});
