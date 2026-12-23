import type { SettingsRegistry } from '@claw/shared-settings';

/** Setting values as they travel with a job, by full key: `convert.audio.maxGainDb`. */
export type SentSettings = Readonly<Record<string, number | boolean>>;

/** The values of one registry, keyed like its accessor map. */
export type SettingValuesOf<R extends SettingsRegistry> = {
  [Name in keyof R['settings']]: R['settings'][Name]['default'] extends boolean ? boolean : number;
};
