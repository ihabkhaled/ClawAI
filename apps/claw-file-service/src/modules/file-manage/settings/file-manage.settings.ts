import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'File search and delete';

/**
 * Search and delete of the user's own files from chat (rule 76). Spread into `fileSettingsRegistry`
 * (`tunable-settings/settings/file.settings.ts`), the one registry of this service.
 */
export const fileManageSettings = {
  fileManageEnabled: defineSetting({
    key: 'file.manage.enabled',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'Let chat search and delete the files a user owns. Off refuses both; the Files page is not affected. A delete always needs the user to confirm the listed files.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  fileManageSearchMaxResults: defineSetting({
    key: 'file.manage.searchMaxResults',
    type: SettingType.Int,
    default: 20,
    min: 1,
    max: 100,
    step: 1,
    unit: 'count',
    description:
      'How many files one search from chat lists. When more match, the answer says so instead of cutting silently.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  fileManageDeleteMaxFiles: defineSetting({
    key: 'file.manage.deleteMaxFiles',
    type: SettingType.Int,
    default: 20,
    min: 1,
    max: 100,
    step: 1,
    unit: 'count',
    description:
      'How many files one confirmed delete from chat may name. More than this is refused with the number; nothing is deleted.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  fileManageScanMaxRows: defineSetting({
    key: 'file.manage.scanMaxRows',
    type: SettingType.Int,
    default: 500,
    min: 100,
    max: 5000,
    step: 100,
    unit: 'files',
    description:
      "How many of a user's newest matching files one search reads. Above it the answer is marked as incomplete and a delete by name asks which file.",
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  fileManageConfirmTtlSeconds: defineSetting({
    key: 'file.manage.confirmTtlSeconds',
    type: SettingType.Int,
    default: 600,
    min: 60,
    max: 3600,
    step: 60,
    unit: 'seconds',
    description:
      'How long the user has to confirm a delete from chat. After it the request must be made again.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
} as const;
