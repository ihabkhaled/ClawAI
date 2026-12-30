import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research reuse';

/** Reuse of public research between jobs (rule 76). Off until the owner turns it on. */
export const deepReuseSettings = {
  deepReuseEnabled: defineSetting({
    key: 'research.deepReuse.enabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description:
      'When on, a completed research-page job with no thread, questions or focus keeps the public addresses it opened, and an equal later job of any user also reads them. No text, topic or owner is kept. A topic check by pattern cannot spot every private topic. Off by default.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  deepReuseMaxAgeHours: defineSetting({
    key: 'research.deepReuse.maxAgeHours',
    type: SettingType.Int,
    default: 24,
    min: 1,
    max: 168,
    step: 1,
    unit: 'hours',
    description:
      'How long after a job finished its public addresses may be given to an equal job. Older rows are deleted.',
    group: GROUP,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
};
