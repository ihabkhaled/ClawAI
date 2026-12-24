import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';
import { RESULT_BYTES_MAX, TOOL_TIMEOUT_MAX_MS } from '../../catalog/constants/catalog.constants';
import { retentionFloorMinutes } from '../../run-ledger/utilities/retention-floor.utility';
import { type PluginSettingRule } from '../types/admin.types';

// The editable settings except the retention, whose minimum is derived from these ranges (below).
const BASE_SETTING_RULES: Readonly<
  Record<
    Exclude<PluginSettingKey, PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES>,
    PluginSettingRule
  >
> = {
  [PluginSettingKey.USER_SERVERS_ENABLED]: { kind: 'boolean' },
  [PluginSettingKey.USER_SERVERS_REQUIRE_APPROVAL]: { kind: 'boolean' },
  [PluginSettingKey.USER_SERVERS_ALLOW_HTTP]: { kind: 'boolean' },
  [PluginSettingKey.LOOP_MAX_ROUNDS]: { kind: 'integer', min: 1, max: 10 },
  [PluginSettingKey.LOOP_MAX_CALLS_PER_TURN]: { kind: 'integer', min: 1, max: 20 },
  [PluginSettingKey.CALL_TIMEOUT_MS]: { kind: 'integer', min: 1000, max: TOOL_TIMEOUT_MAX_MS },
  [PluginSettingKey.CALL_MAX_RESULT_BYTES]: { kind: 'integer', min: 1024, max: RESULT_BYTES_MAX },
  [PluginSettingKey.INVOCATIONS_RETENTION_DAYS]: { kind: 'integer', min: 1, max: 365 },
  [PluginSettingKey.RATE_PER_USER_PER_MINUTE]: { kind: 'integer', min: 1, max: 600 },
  [PluginSettingKey.RATE_PER_USER_CONCURRENT]: { kind: 'integer', min: 1, max: 20 },
  [PluginSettingKey.OAUTH_DISCOVERY_TIMEOUT_MS]: { kind: 'integer', min: 1000, max: 30_000 },
  [PluginSettingKey.OAUTH_DISCOVERY_CACHE_HOURS]: { kind: 'integer', min: 1, max: 168 },
  [PluginSettingKey.CONSENT_ASK_BEFORE_READ]: { kind: 'boolean' },
  [PluginSettingKey.PLATFORMS_BULK_PROBE_MAX_PER_RUN]: { kind: 'integer', min: 1, max: 100 },
  [PluginSettingKey.PLATFORMS_USER_TOOLS_MAX]: { kind: 'integer', min: 1, max: 200 },
  [PluginSettingKey.CONNECTIONS_AUTO_SUGGEST]: { kind: 'boolean' },
  [PluginSettingKey.CONNECTIONS_REQUEST_TTL_MINUTES]: { kind: 'integer', min: 1, max: 60 },
  [PluginSettingKey.CONNECTIONS_MAX_PLATFORMS_PER_TURN]: { kind: 'integer', min: 1, max: 5 },
  [PluginSettingKey.CONNECTIONS_MAX_CANDIDATES]: { kind: 'integer', min: 5, max: 200 },
  [PluginSettingKey.AGENT_TOOLS_MAX_TOOLS]: { kind: 'integer', min: 1, max: 1_000 },
  [PluginSettingKey.AGENT_TOOLS_DESCRIPTION_MAX_CHARS]: { kind: 'integer', min: 50, max: 2_000 },
  [PluginSettingKey.AGENT_TOOLS_LABEL_MAX_CHARS]: { kind: 'integer', min: 20, max: 200 },
  [PluginSettingKey.AGENT_TOOLS_INSTALLS_MAX]: { kind: 'integer', min: 1, max: 2_000 },
  [PluginSettingKey.AGENT_TOOLS_SERVERS_MAX]: { kind: 'integer', min: 1, max: 500 },
  [PluginSettingKey.CONNECTIONS_WAIT_POLL_MS]: { kind: 'integer', min: 200, max: 5_000 },
  [PluginSettingKey.CONNECTIONS_CATALOG_CACHE_MS]: { kind: 'integer', min: 1_000, max: 600_000 },
  [PluginSettingKey.CONNECTIONS_LIST_MAX]: { kind: 'integer', min: 1, max: 500 },
  [PluginSettingKey.CONNECTIONS_POLL_FAST_MS]: { kind: 'integer', min: 500, max: 30_000 },
  [PluginSettingKey.CONNECTIONS_POLL_SLOW_MS]: { kind: 'integer', min: 1_000, max: 120_000 },
  [PluginSettingKey.CONNECTIONS_POLL_FAST_WINDOW_MS]: {
    kind: 'integer',
    min: 10_000,
    max: 3_600_000,
  },
  [PluginSettingKey.CONNECTIONS_POLL_MAX_MS]: { kind: 'integer', min: 60_000, max: 7_200_000 },
  [PluginSettingKey.CONNECTIONS_LINGER_MS]: { kind: 'integer', min: 500, max: 60_000 },
  [PluginSettingKey.CONNECTIONS_CLOSE_DELAY_MS]: { kind: 'integer', min: 500, max: 60_000 },
  [PluginSettingKey.RUN_LEDGER_WAIT_SECONDS]: { kind: 'integer', min: 1, max: 120 },
  [PluginSettingKey.RUN_LEDGER_STALE_SECONDS]: { kind: 'integer', min: 30, max: 900 },
  [PluginSettingKey.RUN_LEDGER_REPLAY_MAX_BYTES]: { kind: 'integer', min: 0, max: 65_536 },
};

const STALE_SECONDS_RULE = BASE_SETTING_RULES[PluginSettingKey.RUN_LEDGER_STALE_SECONDS];

// The editable settings and what each may hold. A key missing here cannot be written.
// `runLedger.retentionMinutes` has a DERIVED minimum (see retentionFloorMinutes), not a typed one: a shorter retention lets
// a claim expire while its request is still running or waiting on a card, and the same change could be made twice.
export const PLUGIN_SETTING_RULES: Readonly<Record<PluginSettingKey, PluginSettingRule>> = {
  ...BASE_SETTING_RULES,
  [PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES]: {
    kind: 'integer',
    min: retentionFloorMinutes(STALE_SECONDS_RULE.kind === 'integer' ? STALE_SECONDS_RULE.max : 0),
    max: 1440,
  },
};

export const ADMIN_CATALOG_LOCALE = 'en';
export const ADMIN_SETTINGS_MAX_KEYS = 20;
export const ADMIN_TOOL_CHANGES_MAX = 64;

export const PLUGIN_SETTING_RULES_BY_KEY: ReadonlyMap<string, PluginSettingRule> = new Map(
  Object.entries(PLUGIN_SETTING_RULES),
);
