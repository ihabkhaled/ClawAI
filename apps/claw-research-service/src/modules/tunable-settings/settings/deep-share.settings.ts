import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** The private live link of a Deep research job (ADR-355). The switch is also how every link is taken down. */
export const deepShareSettings = {
  shareEnabled: defineSetting({
    key: 'research.deepShare.enabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description:
      'When on, the owner of a Deep research job can make a private link that shows its report to anyone holding it. Off, no link can be made and every existing link answers as not available. Off by default.',
    group: 'Deep research worker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  shareReadsPerAddress: defineSetting({
    key: 'research.deepShare.readsPerAddressPerMinute',
    type: SettingType.Int,
    default: 60,
    min: 10,
    max: 10_000,
    step: 1,
    unit: 'reads a minute',
    description:
      'How many times a minute one address may read shared Deep research pages. Counted by the service however the path is written; the web edge also stops at 60 a minute.',
    group: 'Deep research worker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  shareReadsPerLink: defineSetting({
    key: 'research.deepShare.readsPerLinkPerMinute',
    type: SettingType.Int,
    default: 600,
    min: 10,
    max: 10_000,
    step: 1,
    unit: 'reads a minute',
    description:
      'How many times a minute one shared Deep research link may be read, by all its readers together. An open page reads it every 12 seconds while the research runs.',
    group: 'Deep research worker',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
};
