import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/** Every admin-tunable number connector-service owns (rule 76, ADR-300). */
export const connectorSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  ollamaCatalogMaxModels: defineSetting({
    key: 'connector.ollamaCatalogMaxModels',
    type: SettingType.Int,
    default: 250,
    min: 50,
    max: 3000,
    step: 50,
    unit: 'models',
    description:
      'The most models one Ollama Cloud connector sync keeps, from the account list and the public catalogue together. Models above it are left out and the sync log says so. A higher number offers more models and makes each sync, and every screen that lists models, heavier. Applies to the next sync. 250 is the value syncs ran with.',
    group: 'Model catalogue',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
});
