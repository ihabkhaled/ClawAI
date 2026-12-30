import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { readDeepResearchLimits } from '../deep-research-limits.utility';

const CAP_KEY = 'auth.deepResearchUserDailyChargeCapMicroUsd';
const EXTENSIONS_KEY = 'auth.deepResearchMaxExtensionsPerJob';

function readerWith(key: string, value: string) {
  return createLoadedSettingsReader(async () => [storedRow(key, value)]);
}

describe('readDeepResearchLimits', () => {
  it('reads the seeded limits', async () => {
    expect(readDeepResearchLimits(await createLoadedSettingsReader())).toEqual({
      dailyChargeCapMicroUsd: 50_000_000n,
      maxExtensionsPerJob: 5,
      minTopUpMicroUsd: 1_000_000n,
      maxBudgetMicroUsd: 20_000_000n,
    });
  });

  it('keeps a stored 0 as a limit of nothing, not as unreadable', async () => {
    const capped = readDeepResearchLimits(await readerWith(CAP_KEY, '0'));
    const noTopUps = readDeepResearchLimits(await readerWith(EXTENSIONS_KEY, '0'));

    expect(capped.dailyChargeCapMicroUsd).toBe(0n);
    expect(noTopUps.maxExtensionsPerJob).toBe(0);
  });

  it.each(['-1', '1000000001', '2.5', 'many'])(
    'keeps the default daily limit for a stored %s, as the registry does for any bad row',
    async (value) => {
      const limits = readDeepResearchLimits(await readerWith(CAP_KEY, value));

      expect(limits.dailyChargeCapMicroUsd).toBe(50_000_000n);
    },
  );

  it('keeps the default top-up count for a stored value out of bounds', async () => {
    const limits = readDeepResearchLimits(await readerWith(EXTENSIONS_KEY, '51'));

    expect(limits.maxExtensionsPerJob).toBe(5);
  });

  it('gives no daily limit and no largest budget when the settings have never been read', () => {
    expect(readDeepResearchLimits(createSettingsReader())).toEqual({
      dailyChargeCapMicroUsd: null,
      maxExtensionsPerJob: 5,
      minTopUpMicroUsd: 1_000_000n,
      maxBudgetMicroUsd: null,
    });
  });
});
