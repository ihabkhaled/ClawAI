import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';

export const RUNTIME_SETTING_KEYS: readonly PluginSettingKey[] = [
  PluginSettingKey.USER_SERVERS_ENABLED,
  PluginSettingKey.USER_SERVERS_REQUIRE_APPROVAL,
  PluginSettingKey.CALL_TIMEOUT_MS,
  PluginSettingKey.CALL_MAX_RESULT_BYTES,
  PluginSettingKey.RATE_PER_USER_PER_MINUTE,
  PluginSettingKey.RATE_PER_USER_CONCURRENT,
  PluginSettingKey.CONSENT_ASK_BEFORE_READ,
];

export const LOOP_SETTING_KEYS: readonly PluginSettingKey[] = [
  PluginSettingKey.LOOP_MAX_ROUNDS,
  PluginSettingKey.LOOP_MAX_CALLS_PER_TURN,
];

export const AGENT_TOOLS_SETTING_KEYS: readonly PluginSettingKey[] = [
  PluginSettingKey.AGENT_TOOLS_MAX_TOOLS,
  PluginSettingKey.AGENT_TOOLS_DESCRIPTION_MAX_CHARS,
  PluginSettingKey.AGENT_TOOLS_LABEL_MAX_CHARS,
  PluginSettingKey.AGENT_TOOLS_INSTALLS_MAX,
  PluginSettingKey.AGENT_TOOLS_SERVERS_MAX,
];

export const OAUTH_DISCOVERY_SETTING_KEYS: readonly PluginSettingKey[] = [
  PluginSettingKey.OAUTH_DISCOVERY_TIMEOUT_MS,
  PluginSettingKey.OAUTH_DISCOVERY_CACHE_HOURS,
];
