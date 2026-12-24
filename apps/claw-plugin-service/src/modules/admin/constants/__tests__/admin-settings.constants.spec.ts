import { PluginSettingKey } from '../../../../common/enums/plugin-setting-key.enum';
import { TOOL_TIMEOUT_MAX_MS } from '../../../catalog/constants/catalog.constants';
import { CONSENT_REQUEST_TTL_MS } from '../../../consent-requests/constants/consent-requests.constants';
import { retentionFloorMinutes } from '../../../run-ledger/utilities/retention-floor.utility';
import { PLUGIN_SETTING_DEFAULTS } from '../../../seeding/constants/plugin-setting-defaults.constants';
import { PLUGIN_SETTING_RULES } from '../admin-settings.constants';

const MINUTE_MS = 60_000;

describe('the run ledger retention range (finding N2)', () => {
  const retention = PLUGIN_SETTING_RULES[PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES];
  const stale = PLUGIN_SETTING_RULES[PluginSettingKey.RUN_LEDGER_STALE_SECONDS];

  it('cannot be set below the longest card pause plus the longest run, nor below the crash-detection time', () => {
    if (retention.kind !== 'integer' || stale.kind !== 'integer') throw new Error('integer rules');
    const longestCardAndRun = CONSENT_REQUEST_TTL_MS + TOOL_TIMEOUT_MAX_MS;
    expect(retention.min * MINUTE_MS).toBeGreaterThan(longestCardAndRun);
    expect(retention.min * MINUTE_MS).toBeGreaterThan(stale.max * 1000);
    expect(retention.min).toBeGreaterThan(1);
  });

  it('is derived from the existing limits and leaves the seeded default valid', () => {
    if (retention.kind !== 'integer' || stale.kind !== 'integer') throw new Error('integer rules');
    expect(retention.min).toBe(retentionFloorMinutes(stale.max));
    const seeded = PLUGIN_SETTING_DEFAULTS.find(
      (row) => row.key === PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES,
    );
    expect(Number(seeded?.value)).toBeGreaterThanOrEqual(retention.min);
    expect(Number(seeded?.value)).toBeLessThanOrEqual(retention.max);
  });
});
