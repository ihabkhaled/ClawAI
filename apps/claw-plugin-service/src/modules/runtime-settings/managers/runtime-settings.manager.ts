import { Injectable } from '@nestjs/common';

import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';
import {
  settingRuleFor,
  storedSettingValue,
} from '../../admin/utilities/is-valid-setting-value.utility';
import { PLUGIN_SETTING_DEFAULTS } from '../../seeding/constants/plugin-setting-defaults.constants';
import {
  AGENT_TOOLS_SETTING_KEYS,
  LOOP_SETTING_KEYS,
  OAUTH_DISCOVERY_SETTING_KEYS,
  RUNTIME_SETTING_KEYS,
} from '../constants/runtime-settings.constants';
import { RuntimeSettingsRepository } from '../repositories/runtime-settings.repository';
import {
  type AgentToolsSettings,
  type LoopLimits,
  type OAuthDiscoverySettings,
  type RuntimeSettings,
} from '../types/runtime-settings.types';

/**
 * Reads the admin-editable settings the runtime needs. A missing row, or one whose value is no
 * longer valid for its rule, reads as the seeded default, so a bad edit can never widen a limit
 * beyond what the rule allows.
 */
@Injectable()
export class RuntimeSettingsManager {
  constructor(private readonly repository: RuntimeSettingsRepository) {}

  async load(): Promise<RuntimeSettings> {
    const rows = await this.repository.findByKeys(RUNTIME_SETTING_KEYS);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (key: PluginSettingKey): boolean | number => {
      const value = storedSettingValue(settingRuleFor(key), stored.get(key));
      return value ?? this.defaultFor(key);
    };
    return {
      userServersEnabled: read(PluginSettingKey.USER_SERVERS_ENABLED) === true,
      requireApproval: read(PluginSettingKey.USER_SERVERS_REQUIRE_APPROVAL) === true,
      callTimeoutMs: Number(read(PluginSettingKey.CALL_TIMEOUT_MS)),
      maxResultBytes: Number(read(PluginSettingKey.CALL_MAX_RESULT_BYTES)),
      ratePerMinute: Number(read(PluginSettingKey.RATE_PER_USER_PER_MINUTE)),
      concurrentPerUser: Number(read(PluginSettingKey.RATE_PER_USER_CONCURRENT)),
      askBeforeRead: read(PluginSettingKey.CONSENT_ASK_BEFORE_READ) === true,
    };
  }

  /** How long invocation rows and consent requests are kept. */
  async loadRetentionDays(): Promise<number> {
    const key = PluginSettingKey.INVOCATIONS_RETENTION_DAYS;
    const rows = await this.repository.findByKeys([key]);
    return Number(
      storedSettingValue(settingRuleFor(key), rows.at(0)?.value) ?? this.defaultFor(key),
    );
  }

  /** Most tools one user's own connection may list and keep for a platform (platforms.userToolsMax). */
  async loadUserToolsMax(): Promise<number> {
    return this.loadNumber(PluginSettingKey.PLATFORMS_USER_TOOLS_MAX);
  }

  /** How many platforms one "check and publish all ready platforms" run probes (platforms.bulkProbeMaxPerRun). */
  async loadBulkProbeMax(): Promise<number> {
    return this.loadNumber(PluginSettingKey.PLATFORMS_BULK_PROBE_MAX_PER_RUN);
  }

  /** Most platform connections one answer of the connections screen lists (connections.listMax). */
  async loadConnectionsListMax(): Promise<number> {
    return this.loadNumber(PluginSettingKey.CONNECTIONS_LIST_MAX);
  }

  /** The limits of the coding agent's tool list (agentTools.*). */
  async loadAgentTools(): Promise<AgentToolsSettings> {
    const rows = await this.repository.findByKeys(AGENT_TOOLS_SETTING_KEYS);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (key: PluginSettingKey): number =>
      Number(storedSettingValue(settingRuleFor(key), stored.get(key)) ?? this.defaultFor(key));
    return {
      toolsMax: read(PluginSettingKey.AGENT_TOOLS_MAX_TOOLS),
      descriptionMaxChars: read(PluginSettingKey.AGENT_TOOLS_DESCRIPTION_MAX_CHARS),
      labelMaxChars: read(PluginSettingKey.AGENT_TOOLS_LABEL_MAX_CHARS),
      installsMax: read(PluginSettingKey.AGENT_TOOLS_INSTALLS_MAX),
      serversMax: read(PluginSettingKey.AGENT_TOOLS_SERVERS_MAX),
    };
  }

  private async loadNumber(key: PluginSettingKey): Promise<number> {
    const rows = await this.repository.findByKeys([key]);
    return Number(
      storedSettingValue(settingRuleFor(key), rows.at(0)?.value) ?? this.defaultFor(key),
    );
  }

  /** The per-message tool-round and tool-call caps chat-service applies to its loop. */
  async loadLoopLimits(): Promise<LoopLimits> {
    const rows = await this.repository.findByKeys(LOOP_SETTING_KEYS);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (key: PluginSettingKey): number =>
      Number(storedSettingValue(settingRuleFor(key), stored.get(key)) ?? this.defaultFor(key));
    return {
      maxRounds: read(PluginSettingKey.LOOP_MAX_ROUNDS),
      maxCallsPerTurn: read(PluginSettingKey.LOOP_MAX_CALLS_PER_TURN),
    };
  }

  /** How long one discovery request may take and how long what it learned is kept. */
  async loadOAuthDiscovery(): Promise<OAuthDiscoverySettings> {
    const rows = await this.repository.findByKeys(OAUTH_DISCOVERY_SETTING_KEYS);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (key: PluginSettingKey): number =>
      Number(storedSettingValue(settingRuleFor(key), stored.get(key)) ?? this.defaultFor(key));
    return {
      timeoutMs: read(PluginSettingKey.OAUTH_DISCOVERY_TIMEOUT_MS),
      cacheHours: read(PluginSettingKey.OAUTH_DISCOVERY_CACHE_HOURS),
    };
  }

  private defaultFor(key: PluginSettingKey): boolean | number {
    return PLUGIN_SETTING_DEFAULTS.find((entry) => entry.key === key)?.value ?? 0;
  }
}
