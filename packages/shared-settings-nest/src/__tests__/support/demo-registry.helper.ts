import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingType,
} from '@claw/shared-settings';

/** A small registry of the kinds a service defines: a plain key, a dangerous key and a secret-looking key name. */
export const demoRegistry = defineRegistry('demo', {
  limit: defineSetting({
    key: 'demo.limit',
    type: SettingType.Int,
    default: 10,
    min: 1,
    max: 100,
    unit: 'items',
    description: 'Most items one request may carry.',
    group: 'Limits',
    appliesAt: SettingAppliesAt.Live,
  }),
  ceiling: defineSetting({
    key: 'demo.ceiling',
    type: SettingType.Int,
    default: 50,
    min: 0,
    max: 500,
    unit: 'items',
    description: 'A ceiling that moves safety.',
    group: 'Safety',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
  }),
  tokenWindow: defineSetting({
    key: 'demo.tokenWindow',
    type: SettingType.Int,
    default: 30,
    min: 1,
    max: 300,
    unit: 's',
    description: 'A key whose name looks like a credential.',
    group: 'Limits',
    appliesAt: SettingAppliesAt.NextRun,
  }),
});
