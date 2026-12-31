import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';
import { DeepResearchPriceLineKey } from '@claw/shared-types';

/** 0 means the option is not offered. */
const optionPriceSetting = (name: string, option: string): SettingDefinition<SettingType.Int> =>
  defineSetting({
    key: `auth.deepResearchOption${name}PriceMicroUsd`,
    type: SettingType.Int,
    default: 0,
    min: 0,
    max: 100_000_000,
    step: 50_000,
    unit: 'micro-USD',
    description: `What adding ${option} to one Deep research job costs under the new price rule. It is paid inside the limit the user accepts. 0 means not offered. An option the released search cannot run is not offered whatever this says. 1,000,000 is $1.00.`,
    group: 'Credit',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Refuse,
  });

/** The price of each option a user may add (rule 76), keyed by the price line it becomes. */
export const deepResearchOptionPriceByLine = {
  [DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO]: optionPriceSetting('Video', 'video analysis'),
  [DeepResearchPriceLineKey.EXTRA_LANGUAGES]: optionPriceSetting('Languages', 'extra languages'),
  [DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH]: optionPriceSetting(
    'Exhaustive',
    'exhaustive search',
  ),
  [DeepResearchPriceLineKey.SECOND_REVIEW]: optionPriceSetting('SecondReview', 'a second review'),
};

/** The same definitions under registry names, spread into `authSettingsRegistry`. */
export const deepResearchOptionSettingDefinitions = {
  deepResearchOptionVideoPriceMicroUsd:
    deepResearchOptionPriceByLine[DeepResearchPriceLineKey.AUDIOVISUAL_VIDEO],
  deepResearchOptionLanguagesPriceMicroUsd:
    deepResearchOptionPriceByLine[DeepResearchPriceLineKey.EXTRA_LANGUAGES],
  deepResearchOptionExhaustivePriceMicroUsd:
    deepResearchOptionPriceByLine[DeepResearchPriceLineKey.EXHAUSTIVE_SEARCH],
  deepResearchOptionSecondReviewPriceMicroUsd:
    deepResearchOptionPriceByLine[DeepResearchPriceLineKey.SECOND_REVIEW],
};
