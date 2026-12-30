import {
  createLoadedSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { readDeepResearchPriceRule } from '../deep-research-price-rule.utility';

const MARGIN_KEY = 'auth.deepResearchGrossMarginBps';

function readerWithMargin(value: string) {
  return createLoadedSettingsReader(async () => [storedRow(MARGIN_KEY, value)]);
}

describe('readDeepResearchPriceRule', () => {
  it('returns the rule once the margin is set', async () => {
    expect(readDeepResearchPriceRule(await readerWithMargin('2500'))).toEqual({
      grossMarginBps: 2500,
      optionGoodResultBps: 3000,
      optionFullPriceBps: 5000,
      successCoverageBps: 3000,
    });
  });

  it('refuses while the margin is not set, which is the default', async () => {
    expect(readDeepResearchPriceRule(await createLoadedSettingsReader())).toBeNull();
  });

  it.each(['0', '10000', '-1', '25.5', 'many'])('refuses a stored margin of %s', async (value) => {
    expect(readDeepResearchPriceRule(await readerWithMargin(value))).toBeNull();
  });

  it('refuses when the settings have never been read', () => {
    expect(readDeepResearchPriceRule(createSettingsReader())).toBeNull();
  });
});
