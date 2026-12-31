import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/**
 * The price lines that give a newly priced model its access class (ADR-344). A class decides which plans may use
 * the model, so a change is dangerous. It applies to the next first price: a model that already has a class keeps it.
 * The defaults are the lines routing ran with for token prices, and for per-unit prices the classes the seeded
 * media rows already hold.
 */
function intSetting(spec: {
  key: string;
  default: number;
  max: number;
  unit: string;
  description: string;
}): SettingDefinition<SettingType.Int> {
  return defineSetting({
    ...spec,
    type: SettingType.Int,
    min: 1,
    step: 1,
    group: 'Access by price',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  });
}

const TOKEN_UNIT = 'USD per million tokens';
const MICRO_UNIT = 'micro-USD';

export const accessClassSettings = {
  accessStandardFromUsdPerMillion: intSetting({
    key: 'routing.accessStandardFromUsdPerMillion',
    default: 1,
    max: 10_000,
    unit: TOKEN_UNIT,
    description:
      'A newly priced text model whose dearer token price (input or output) is at least this many US dollars per million tokens gets the Mid class (STANDARD). Below it the class is Low (CHEAP). Models that already have a class keep it.',
  }),
  accessPremiumFromUsdPerMillion: intSetting({
    key: 'routing.accessPremiumFromUsdPerMillion',
    default: 6,
    max: 10_000,
    unit: TOKEN_UNIT,
    description:
      'A newly priced text model whose dearer token price is at least this many US dollars per million tokens gets the High class (PREMIUM), so plans without that class cannot use it. Models that already have a class keep it.',
  }),
  accessUltraFromUsdPerMillion: intSetting({
    key: 'routing.accessUltraFromUsdPerMillion',
    default: 40,
    max: 10_000,
    unit: TOKEN_UNIT,
    description:
      'A newly priced text model whose dearer token price is at least this many US dollars per million tokens gets the Top class (ULTRA). Models that already have a class keep it.',
  }),
  accessImagePremiumFromMicroUsd: intSetting({
    key: 'routing.accessImagePremiumFromMicroUsd',
    default: 150_000,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced picture model that costs at least this much per picture gets the High class (PREMIUM). 1,000,000 is one US dollar. Below it the class is Mid (STANDARD).',
  }),
  accessImageUltraFromMicroUsd: intSetting({
    key: 'routing.accessImageUltraFromMicroUsd',
    default: 500_000,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced picture model that costs at least this much per picture gets the Top class (ULTRA). 1,000,000 is one US dollar.',
  }),
  accessVideoPremiumFromMicroUsd: intSetting({
    key: 'routing.accessVideoPremiumFromMicroUsd',
    default: 300_000,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced video model that costs at least this much per second of video gets the High class (PREMIUM). 1,000,000 is one US dollar. Below it the class is Mid (STANDARD).',
  }),
  accessVideoUltraFromMicroUsd: intSetting({
    key: 'routing.accessVideoUltraFromMicroUsd',
    default: 1_000_000,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced video model that costs at least this much per second of video gets the Top class (ULTRA). 1,000,000 is one US dollar.',
  }),
  accessAudioPremiumFromMicroUsd: intSetting({
    key: 'routing.accessAudioPremiumFromMicroUsd',
    default: 200,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced transcription model that costs at least this much per second of audio gets the High class (PREMIUM). 1,000,000 is one US dollar. Below it the class is Mid (STANDARD).',
  }),
  accessAudioUltraFromMicroUsd: intSetting({
    key: 'routing.accessAudioUltraFromMicroUsd',
    default: 1_000,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced transcription model that costs at least this much per second of audio gets the Top class (ULTRA). 1,000,000 is one US dollar.',
  }),
  accessSpeechPremiumFromMicroUsd: intSetting({
    key: 'routing.accessSpeechPremiumFromMicroUsd',
    default: 150,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced speech model that costs at least this much per character gets the High class (PREMIUM). 1,000,000 is one US dollar. Below it the class is Mid (STANDARD).',
  }),
  accessSpeechUltraFromMicroUsd: intSetting({
    key: 'routing.accessSpeechUltraFromMicroUsd',
    default: 500,
    max: 1_000_000_000,
    unit: MICRO_UNIT,
    description:
      'A newly priced speech model that costs at least this much per character gets the Top class (ULTRA). 1,000,000 is one US dollar.',
  }),
};
