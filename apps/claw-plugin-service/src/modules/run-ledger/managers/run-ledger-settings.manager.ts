import { Injectable } from '@nestjs/common';

import { PluginSettingKey } from '../../../common/enums/plugin-setting-key.enum';
import {
  settingRuleFor,
  storedSettingValue,
} from '../../admin/utilities/is-valid-setting-value.utility';
import { PLUGIN_SETTING_DEFAULTS } from '../../seeding/constants/plugin-setting-defaults.constants';
import {
  RUN_LEDGER_MS_PER_MINUTE,
  RUN_LEDGER_MS_PER_SECOND,
  RUN_LEDGER_SETTING_KEYS,
} from '../constants/run-ledger.constants';
import { RunLedgerSettingsRepository } from '../repositories/run-ledger-settings.repository';
import type { RunLedgerSettings } from '../types/run-ledger.types';

/** Reads the `runLedger.*` admin settings. A missing or out-of-range value reads as the seeded default. */
@Injectable()
export class RunLedgerSettingsManager {
  constructor(private readonly repository: RunLedgerSettingsRepository) {}

  async load(): Promise<RunLedgerSettings> {
    const rows = await this.repository.findByKeys(RUN_LEDGER_SETTING_KEYS);
    const stored = new Map(rows.map((row) => [row.key, row.value]));
    const read = (key: PluginSettingKey): number =>
      Number(storedSettingValue(settingRuleFor(key), stored.get(key)) ?? this.defaultFor(key));
    return {
      retentionMs: read(PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES) * RUN_LEDGER_MS_PER_MINUTE,
      waitMs: read(PluginSettingKey.RUN_LEDGER_WAIT_SECONDS) * RUN_LEDGER_MS_PER_SECOND,
      staleMs: read(PluginSettingKey.RUN_LEDGER_STALE_SECONDS) * RUN_LEDGER_MS_PER_SECOND,
      replayMaxBytes: read(PluginSettingKey.RUN_LEDGER_REPLAY_MAX_BYTES),
    };
  }

  private defaultFor(key: PluginSettingKey): number {
    const value = PLUGIN_SETTING_DEFAULTS.find((entry) => entry.key === key)?.value ?? 0;
    return Number(value);
  }
}
