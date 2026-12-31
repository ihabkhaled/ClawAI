import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Deep research alerts';

/** One whole-number alert threshold. A missing or bad stored value falls back to the default, so alerts never go blind. */
function alertSetting(input: {
  key: string;
  default: number;
  min: number;
  max: number;
  unit: string;
  description: string;
}): ReturnType<typeof defineSetting<SettingType.Int>> {
  return defineSetting({
    key: input.key,
    type: SettingType.Int,
    default: input.default,
    min: input.min,
    max: input.max,
    step: 1,
    unit: input.unit,
    description: input.description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/** When a Deep research job is worth telling the operator about (rule 76). They only change alerts, never a job. */
export const deepAlertSettings = {
  alertStuckAfterMinutes: alertSetting({
    key: 'research.deepAlerts.stuckAfterMinutes',
    default: 60,
    min: 10,
    max: 1440,
    unit: 'minutes',
    description:
      'A job that has not ended counts as stuck after this long without progress, or this long past its lifetime or its owner answer deadline. Lower warns sooner; too low also warns about jobs that are only slow. It changes alerts only, never the job.',
  }),
  alertOverspendTolerancePercent: alertSetting({
    key: 'research.deepAlerts.overspendTolerancePercent',
    default: 10,
    min: 0,
    max: 100,
    unit: 'percent',
    description:
      'A job counts as overspent when its real cost passes its cost limit by more than this share of the limit. A single paid call billed above the amount held for it always counts, whatever this says. It changes alerts only; the owner is never charged above the limit.',
  }),
  alertSuccessLinePercent: alertSetting({
    key: 'research.deepAlerts.successLinePercent',
    default: 30,
    min: 1,
    max: 100,
    unit: 'percent',
    description:
      'A delivered job is reported when fewer than this share of its searches were answered, or of its page reads worked. It changes alerts only: the job is delivered and settled as usual.',
  }),
  alertWindowHours: alertSetting({
    key: 'research.deepAlerts.windowHours',
    default: 24,
    min: 1,
    max: 168,
    unit: 'hours',
    description:
      'How far back the overspent, under the success line and refunded job alerts look. An alert stays up this long after such a job, then clears by itself.',
  }),
} as const;
