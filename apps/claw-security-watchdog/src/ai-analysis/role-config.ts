import { logger } from '../shared/logger';
import { getDatabase } from '../shared/mongo-client';
import type { ModelRef, WatchdogAnalysisRole, WatchdogModelRoleConfig } from './types';

/** Fixed pipeline order. A role not present (or disabled) in the resolved config list is skipped. */
export const ROLE_EXECUTION_ORDER: readonly WatchdogAnalysisRole[] = [
  'triage',
  'deep-analysis',
  'false-positive-check',
  'impact-assessment',
  'remediation-advice',
];

const OLLAMA_CLOUD = 'OLLAMA_CLOUD';

/**
 * Out-of-the-box defaults so this pipeline is never fully unconfigured — fail toward alerting,
 * never toward doing nothing. Ollama Cloud is the owner-stated default provider; `triage`,
 * `deep-analysis` and `false-positive-check` are enabled by default (the task's minimum 3
 * roles), `impact-assessment` and `remediation-advice` ship disabled until an admin opts in.
 * Every one of these can be overridden per-role, per-model, from `watchdog_model_config` — see
 * {@link WatchdogModelRoleConfigDocument} below.
 */
export const DEFAULT_WATCHDOG_ROLE_CONFIGS: readonly WatchdogModelRoleConfig[] = [
  {
    role: 'triage',
    primary: { provider: OLLAMA_CLOUD, model: 'gpt-oss:20b' },
    fallbacks: [
      { provider: OLLAMA_CLOUD, model: 'llama3.1:8b' },
      { provider: 'OPENAI', model: 'gpt-4o-mini' },
    ],
    enabled: true,
  },
  {
    role: 'deep-analysis',
    primary: { provider: OLLAMA_CLOUD, model: 'gpt-oss:120b' },
    fallbacks: [
      { provider: OLLAMA_CLOUD, model: 'qwen2.5:72b' },
      { provider: 'OPENAI', model: 'gpt-4.1' },
    ],
    enabled: true,
  },
  {
    role: 'false-positive-check',
    primary: { provider: OLLAMA_CLOUD, model: 'llama3.1:8b' },
    fallbacks: [{ provider: OLLAMA_CLOUD, model: 'gpt-oss:20b' }],
    enabled: true,
  },
  {
    role: 'impact-assessment',
    primary: { provider: OLLAMA_CLOUD, model: 'gpt-oss:120b' },
    fallbacks: [{ provider: OLLAMA_CLOUD, model: 'qwen2.5:72b' }],
    enabled: false,
  },
  {
    role: 'remediation-advice',
    primary: { provider: OLLAMA_CLOUD, model: 'gpt-oss:20b' },
    fallbacks: [{ provider: OLLAMA_CLOUD, model: 'llama3.1:8b' }],
    enabled: false,
  },
];

export interface WatchdogModelRoleConfigRepository {
  getRoleConfigs(): Promise<WatchdogModelRoleConfig[]>;
}

/** Fixed list — for tests, and for a deployment that has not wired up admin-settings yet. */
export class StaticWatchdogModelRoleConfigRepository implements WatchdogModelRoleConfigRepository {
  constructor(
    private readonly configs: readonly WatchdogModelRoleConfig[] = DEFAULT_WATCHDOG_ROLE_CONFIGS,
  ) {}

  async getRoleConfigs(): Promise<WatchdogModelRoleConfig[]> {
    return [...this.configs];
  }
}

/**
 * The Mongo collection name the admin-settings subsystem is expected to write to.
 *
 * INTEGRATION NOTE for the admin-settings agent: `MongoWatchdogModelRoleConfigRepository` below
 * assumes `watchdog_model_config` lives in the same Mongo deployment/database this service
 * already connects to (`WATCHDOG_MONGO_URI` / `claw_security_watchdog`, see
 * `src/shared/mongo-client.ts` — that file is this service's shared skeleton and is not to be
 * edited here; this module only reads from it). If admin-settings instead owns this collection in
 * a different service's own database, replace the `getCollection` default below with an internal
 * HTTP call to admin-settings' own `/internal/...` route (the pattern every other service in this
 * monorepo uses for cross-service reads, e.g. routing-service's internal controllers) — nothing
 * else in this module needs to change, because everything downstream depends only on
 * {@link WatchdogModelRoleConfigRepository}, never on Mongo directly.
 */
export const WATCHDOG_MODEL_CONFIG_COLLECTION = 'watchdog_model_config';

/**
 * The document shape this service expects admin-settings to write, one document per role. A role
 * with no document (or `enabled: false`) falls back to its entry in
 * {@link DEFAULT_WATCHDOG_ROLE_CONFIGS}.
 */
export interface WatchdogModelRoleConfigDocument {
  role: WatchdogAnalysisRole;
  primary: ModelRef;
  fallbacks: ModelRef[];
  enabled?: boolean;
  updatedAt?: Date;
}

/** The minimal surface this module needs from a Mongo collection — never the full driver type. */
export interface WatchdogModelConfigCollectionPort {
  find(filter?: Record<string, unknown>): { toArray(): Promise<WatchdogModelRoleConfigDocument[]> };
}

async function defaultGetWatchdogModelConfigCollection(): Promise<WatchdogModelConfigCollectionPort> {
  const database = await getDatabase();
  return database.collection<WatchdogModelRoleConfigDocument>(WATCHDOG_MODEL_CONFIG_COLLECTION);
}

function documentToConfig(document: WatchdogModelRoleConfigDocument): WatchdogModelRoleConfig {
  return {
    role: document.role,
    primary: document.primary,
    fallbacks: document.fallbacks,
    enabled: document.enabled ?? true,
  };
}

function mergeConfig(
  defaultConfig: WatchdogModelRoleConfig,
  override: WatchdogModelRoleConfigDocument | undefined,
): WatchdogModelRoleConfig {
  return override === undefined ? defaultConfig : documentToConfig(override);
}

/**
 * Reads admin-configured role overrides from `watchdog_model_config` and fills every role the
 * admin has not configured (or has explicitly disabled) from {@link DEFAULT_WATCHDOG_ROLE_CONFIGS}.
 * A read failure (collection missing, Mongo unreachable, admin-settings not deployed yet) never
 * disables the pipeline: it is logged and this falls back to the static defaults entirely — same
 * fail-toward-alert posture as the rest of this module.
 */
export class MongoWatchdogModelRoleConfigRepository implements WatchdogModelRoleConfigRepository {
  constructor(
    private readonly getCollection: () => Promise<WatchdogModelConfigCollectionPort> = defaultGetWatchdogModelConfigCollection,
    private readonly defaults: readonly WatchdogModelRoleConfig[] = DEFAULT_WATCHDOG_ROLE_CONFIGS,
  ) {}

  async getRoleConfigs(): Promise<WatchdogModelRoleConfig[]> {
    const documents = await this.readDocuments();
    const byRole = new Map(documents.map((document) => [document.role, document]));

    const merged = this.defaults.map((defaultConfig) =>
      mergeConfig(defaultConfig, byRole.get(defaultConfig.role)),
    );

    const defaultRoles = new Set(this.defaults.map((config) => config.role));
    const extraRoles = documents
      .filter((document) => !defaultRoles.has(document.role))
      .map(documentToConfig);

    return [...merged, ...extraRoles];
  }

  private async readDocuments(): Promise<WatchdogModelRoleConfigDocument[]> {
    try {
      const collection = await this.getCollection();
      return await collection.find({}).toArray();
    } catch (error) {
      logger.warn(
        { err: error },
        'failed to read watchdog_model_config, falling back to DEFAULT_WATCHDOG_ROLE_CONFIGS',
      );
      return [];
    }
  }
}
