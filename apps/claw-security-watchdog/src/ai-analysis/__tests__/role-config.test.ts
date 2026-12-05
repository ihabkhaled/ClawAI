import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WATCHDOG_ROLE_CONFIGS,
  MongoWatchdogModelRoleConfigRepository,
  ROLE_EXECUTION_ORDER,
  StaticWatchdogModelRoleConfigRepository,
  type WatchdogModelRoleConfigDocument,
} from '../role-config';
import type { WatchdogAnalysisRole, WatchdogModelRoleConfig } from '../types';

function requireDefaultConfig(role: WatchdogAnalysisRole): WatchdogModelRoleConfig {
  const config = DEFAULT_WATCHDOG_ROLE_CONFIGS.find((candidate) => candidate.role === role);
  if (config === undefined) {
    throw new Error(`test fixture error: no default config for role ${role}`);
  }
  return config;
}

describe('StaticWatchdogModelRoleConfigRepository', () => {
  it('defaults to DEFAULT_WATCHDOG_ROLE_CONFIGS', async () => {
    const repository = new StaticWatchdogModelRoleConfigRepository();
    expect(await repository.getRoleConfigs()).toEqual(DEFAULT_WATCHDOG_ROLE_CONFIGS);
  });
});

describe('MongoWatchdogModelRoleConfigRepository', () => {
  it('overrides a role the admin configured and keeps defaults for the rest', async () => {
    const overrideDocument: WatchdogModelRoleConfigDocument = {
      role: 'triage',
      primary: { provider: 'OPENAI', model: 'gpt-4.1-mini' },
      fallbacks: [],
      enabled: true,
    };
    const fakeCollection = {
      find: (): { toArray: () => Promise<WatchdogModelRoleConfigDocument[]> } => ({
        toArray: async () => [overrideDocument],
      }),
    };

    const repository = new MongoWatchdogModelRoleConfigRepository(async () => fakeCollection);
    const configs = await repository.getRoleConfigs();

    const triage = configs.find((config) => config.role === 'triage');
    expect(triage?.primary).toEqual({ provider: 'OPENAI', model: 'gpt-4.1-mini' });

    const deepAnalysis = configs.find((config) => config.role === 'deep-analysis');
    expect(deepAnalysis).toEqual(requireDefaultConfig('deep-analysis'));
  });

  it('falls back to defaults entirely when Mongo is unreachable', async () => {
    const repository = new MongoWatchdogModelRoleConfigRepository(async () => {
      throw new Error('mongo down');
    });

    const configs = await repository.getRoleConfigs();
    expect(configs).toEqual(DEFAULT_WATCHDOG_ROLE_CONFIGS);
  });

  it('respects an admin disabling a default role', async () => {
    const disableDocument: WatchdogModelRoleConfigDocument = {
      role: 'deep-analysis',
      primary: requireDefaultConfig('deep-analysis').primary,
      fallbacks: [],
      enabled: false,
    };
    const fakeCollection = {
      find: (): { toArray: () => Promise<WatchdogModelRoleConfigDocument[]> } => ({
        toArray: async () => [disableDocument],
      }),
    };
    const repository = new MongoWatchdogModelRoleConfigRepository(async () => fakeCollection);

    const configs = await repository.getRoleConfigs();
    expect(configs.find((config) => config.role === 'deep-analysis')?.enabled).toBe(false);
  });

  it('still surfaces a document naming a role outside the known 5, rather than dropping it silently', async () => {
    // `WatchdogAnalysisRole` is a closed union in this version of the code, but the database is
    // external, untyped data — a future role id, or a typo, must not vanish without a trace.
    const unknownRoleDocument = {
      role: 'future-role',
      primary: { provider: 'OPENAI', model: 'custom-model' },
      fallbacks: [],
      enabled: true,
    } as unknown as WatchdogModelRoleConfigDocument;
    const fakeCollection = {
      find: (): { toArray: () => Promise<WatchdogModelRoleConfigDocument[]> } => ({
        toArray: async () => [unknownRoleDocument],
      }),
    };
    const repository = new MongoWatchdogModelRoleConfigRepository(async () => fakeCollection);

    const configs = await repository.getRoleConfigs();
    expect(configs).toHaveLength(DEFAULT_WATCHDOG_ROLE_CONFIGS.length + 1);
    expect(configs.map((config) => config.role)).toContain('future-role');
  });
});

describe('ROLE_EXECUTION_ORDER', () => {
  it('lists every default role exactly once', () => {
    expect(new Set(ROLE_EXECUTION_ORDER).size).toBe(ROLE_EXECUTION_ORDER.length);
    for (const config of DEFAULT_WATCHDOG_ROLE_CONFIGS) {
      expect(ROLE_EXECUTION_ORDER).toContain(config.role);
    }
  });
});
