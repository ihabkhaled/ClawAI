import { PluginSettingKey } from '../../../../common/enums/plugin-setting-key.enum';
import { RunLedgerSettingsManager } from '../run-ledger-settings.manager';

function manager(rows: Array<{ key: string; value: unknown }>) {
  return new RunLedgerSettingsManager({ findByKeys: vi.fn().mockResolvedValue(rows) } as never);
}

describe('RunLedgerSettingsManager', () => {
  it('reads the seeded defaults when nothing is stored', async () => {
    await expect(manager([]).load()).resolves.toEqual({
      retentionMs: 30 * 60_000,
      waitMs: 45_000,
      staleMs: 120_000,
      replayMaxBytes: 4000,
    });
  });

  it('uses what an admin stored, in the right unit', async () => {
    const settings = await manager([
      { key: PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES, value: 45 },
      { key: PluginSettingKey.RUN_LEDGER_WAIT_SECONDS, value: 5 },
    ]).load();
    expect(settings.retentionMs).toBe(45 * 60_000);
    expect(settings.waitMs).toBe(5000);
  });

  it('a retention below the derived floor (a minute is shorter than a card pause) reads as the default (N2)', async () => {
    for (const tooShort of [1, 5, 18]) {
      const settings = await manager([
        { key: PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES, value: tooShort },
      ]).load();
      expect(settings.retentionMs).toBe(30 * 60_000);
    }
  });

  it('an out-of-range or wrong-typed stored value reads as the default, never as zero or a huge wait', async () => {
    const settings = await manager([
      { key: PluginSettingKey.RUN_LEDGER_RETENTION_MINUTES, value: 100000 },
      { key: PluginSettingKey.RUN_LEDGER_WAIT_SECONDS, value: 'soon' },
      { key: PluginSettingKey.RUN_LEDGER_STALE_SECONDS, value: 1 },
    ]).load();
    expect(settings.retentionMs).toBe(30 * 60_000);
    expect(settings.waitMs).toBe(45_000);
    expect(settings.staleMs).toBe(120_000);
  });
});
