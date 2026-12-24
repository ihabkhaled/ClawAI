import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** `[default, min, max]` */
type Range = readonly [number, number, number];

export type SettingBuilders = {
  int: (
    key: string,
    unit: string,
    range: Range,
    description: string,
  ) => SettingDefinition<SettingType.Int>;
  flag: (
    key: string,
    description: string,
    isOnByDefault?: boolean,
  ) => SettingDefinition<SettingType.Bool>;
};

/** The two kinds of setting every engine has: a whole number and a switch, under one admin group. */
export function settingBuilders(group: string): SettingBuilders {
  return {
    int: (key, unit, [value, min, max], description) =>
      defineSetting({
        key,
        type: SettingType.Int,
        default: value,
        min,
        max,
        unit,
        description,
        group,
        appliesAt: SettingAppliesAt.NextRun,
        danger: SettingDanger.Caution,
        failMode: SettingFailMode.Default,
      }),
    flag: (key, description, isOnByDefault = true) =>
      defineSetting({
        key,
        type: SettingType.Bool,
        default: isOnByDefault,
        unit: 'on/off',
        description,
        group,
        appliesAt: SettingAppliesAt.NextRun,
        danger: SettingDanger.None,
        failMode: SettingFailMode.Default,
      }),
  };
}
