import type { CachedSettingsReader, SettingDefinition, SettingType } from '@claw/shared-settings';
import { MicroUsdPerUsd } from '../constants/model-cost.constants';
import { accessClassSettings } from '../settings/access-class.settings';
import { type AccessClassEdges } from '../types/access-class.types';

/** The class lines in force now: the registry settings, or their defaults when no reader is given. */
export function readAccessClassEdges(reader?: CachedSettingsReader): AccessClassEdges {
  const read = (definition: SettingDefinition<SettingType.Int>): number =>
    reader === undefined ? definition.default : reader.get(definition);
  const s = accessClassSettings;
  return {
    tokens: {
      standardFrom: read(s.accessStandardFromUsdPerMillion) * MicroUsdPerUsd,
      premiumFrom: read(s.accessPremiumFromUsdPerMillion) * MicroUsdPerUsd,
      ultraFrom: read(s.accessUltraFromUsdPerMillion) * MicroUsdPerUsd,
    },
    image: {
      premiumFrom: read(s.accessImagePremiumFromMicroUsd),
      ultraFrom: read(s.accessImageUltraFromMicroUsd),
    },
    video: {
      premiumFrom: read(s.accessVideoPremiumFromMicroUsd),
      ultraFrom: read(s.accessVideoUltraFromMicroUsd),
    },
    audio: {
      premiumFrom: read(s.accessAudioPremiumFromMicroUsd),
      ultraFrom: read(s.accessAudioUltraFromMicroUsd),
    },
    speech: {
      premiumFrom: read(s.accessSpeechPremiumFromMicroUsd),
      ultraFrom: read(s.accessSpeechUltraFromMicroUsd),
    },
  };
}
