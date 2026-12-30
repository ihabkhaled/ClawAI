import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** The privacy check in front of a Deep research job (kept apart: the job-run keys beside it are all numbers). */
export const deepDisclosureSettings = {
  disclosureCheckEnabled: defineSetting({
    key: 'research.deepJob.disclosureCheckEnabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description:
      'When on, a Deep research question that looks like it holds personal, health, money or confidential details is not sent to any outside service until its owner agrees, and a password or key is never sent. Only the Deep research page can ask that question; chat, side-by-side comparisons and the labs cannot yet, so there such a question is refused. It also offers starting a research by voice on that page. Off by default.',
    group: 'Deep research worker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
};
