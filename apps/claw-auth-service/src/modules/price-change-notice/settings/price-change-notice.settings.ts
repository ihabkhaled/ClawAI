import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/**
 * The price change email (owner decision 2026-12-25). Spread into `authSettingsRegistry` so the values are
 * seeded, audited and editable on the admin settings page. Off until an administrator turns it on.
 */
export const priceChangeNoticeSettingDefinitions = {
  priceChangeNoticeEnabled: defineSetting({
    key: 'auth.billing.priceChangeNotice.enabled',
    type: SettingType.Bool,
    default: false,
    unit: 'on/off',
    description:
      'Email a paying user, before their paid term ends, that buying the plan again will cost more than they paid. Off sends nothing.',
    group: 'Billing',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Dangerous,
    failMode: SettingFailMode.Default,
  }),
  priceChangeNoticeDaysBeforeEnd: defineSetting({
    key: 'auth.billing.priceChangeNotice.daysBeforeEnd',
    type: SettingType.Int,
    default: 14,
    min: 1,
    max: 60,
    step: 1,
    unit: 'days',
    description: 'How many days before a paid term ends the price change email is sent.',
    group: 'Billing',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
  priceChangeNoticeBatchSize: defineSetting({
    key: 'auth.billing.priceChangeNotice.batchSize',
    type: SettingType.Int,
    default: 200,
    min: 1,
    max: 2_000,
    step: 1,
    unit: 'count',
    description: 'Most price change emails one hourly run sends. The rest go in the next run.',
    group: 'Billing',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  priceChangeNoticeMaxAttempts: defineSetting({
    key: 'auth.billing.priceChangeNotice.maxAttempts',
    type: SettingType.Int,
    default: 3,
    min: 1,
    max: 10,
    step: 1,
    unit: 'count',
    description:
      'Most times one price change email is tried when the mail server refuses it. A sent mail is never sent again.',
    group: 'Billing',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.None,
    failMode: SettingFailMode.Default,
  }),
};
