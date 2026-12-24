import { Injectable } from '@nestjs/common';

import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';
import {
  settingRuleFor,
  storedSettingValue,
} from '../../admin/utilities/is-valid-setting-value.utility';
import { PLUGIN_SETTING_DEFAULTS } from '../../seeding/constants/plugin-setting-defaults.constants';
import { ConnectSettingsRepository } from '../repositories/connect-settings.repository';
import {
  CONNECT_CANDIDATES_HARD_MAX,
  CONNECT_MS_PER_MINUTE,
  CONNECT_SETTING_KEYS,
} from '../constants/connect-requests.constants';
import type { ConnectSettings } from '../types/connect-request.types';

/** Reads the `connections.*` admin settings. A missing or out-of-range value reads as the seeded default. */
@Injectable()
export class ConnectSettingsManager {
  constructor(private readonly repository: ConnectSettingsRepository) {}

  async load(): Promise<ConnectSettings> {
    const rows = await this.repository.findByKeys(CONNECT_SETTING_KEYS);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (key: PluginSettingKey): boolean | number =>
      storedSettingValue(settingRuleFor(key), stored.get(key)) ?? this.defaultFor(key);
    return {
      autoSuggest: read(PluginSettingKey.CONNECTIONS_AUTO_SUGGEST) === true,
      requestTtlMs:
        Number(read(PluginSettingKey.CONNECTIONS_REQUEST_TTL_MINUTES)) * CONNECT_MS_PER_MINUTE,
      maxPlatformsPerTurn: Number(read(PluginSettingKey.CONNECTIONS_MAX_PLATFORMS_PER_TURN)),
      maxCandidates: Math.min(
        Number(read(PluginSettingKey.CONNECTIONS_MAX_CANDIDATES)),
        CONNECT_CANDIDATES_HARD_MAX,
      ),
      waitPollMs: Number(read(PluginSettingKey.CONNECTIONS_WAIT_POLL_MS)),
      catalogCacheMs: Number(read(PluginSettingKey.CONNECTIONS_CATALOG_CACHE_MS)),
      clientTiming: {
        pollFastMs: Number(read(PluginSettingKey.CONNECTIONS_POLL_FAST_MS)),
        pollSlowMs: Number(read(PluginSettingKey.CONNECTIONS_POLL_SLOW_MS)),
        pollFastWindowMs: Number(read(PluginSettingKey.CONNECTIONS_POLL_FAST_WINDOW_MS)),
        pollMaxMs: Number(read(PluginSettingKey.CONNECTIONS_POLL_MAX_MS)),
        lingerMs: Number(read(PluginSettingKey.CONNECTIONS_LINGER_MS)),
        closeDelayMs: Number(read(PluginSettingKey.CONNECTIONS_CLOSE_DELAY_MS)),
      },
    };
  }

  private defaultFor(key: PluginSettingKey): boolean | number {
    return PLUGIN_SETTING_DEFAULTS.find((entry) => entry.key === key)?.value ?? 0;
  }
}
