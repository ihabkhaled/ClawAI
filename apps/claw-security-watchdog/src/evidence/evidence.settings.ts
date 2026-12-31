import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  type SettingDefinition,
  SettingType,
} from '@claw/shared-settings';

const GROUP = 'Incident evidence';
const APPLIES = SettingAppliesAt.NextRun;

function whole(
  name: string,
  value: number,
  min: number,
  max: number,
  unit: string,
  description: string,
): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key: `watchdog.evidence.${name}`,
    type: SettingType.Int,
    default: value,
    min,
    max,
    unit,
    description,
    group: GROUP,
    appliesAt: APPLIES,
  });
}

export const evidenceSettingsRegistry = defineRegistry('watchdog', {
  enabled: defineSetting({
    key: 'watchdog.evidence.enabled',
    type: SettingType.Bool,
    default: false,
    unit: '',
    description: 'Save the log lines around each new high threat alert.',
    group: GROUP,
    appliesAt: APPLIES,
  }),
  delaySeconds: whole(
    'delaySeconds',
    60,
    10,
    600,
    'seconds',
    'Wait after the window for late lines.',
  ),
  windowSeconds: whole(
    'windowSeconds',
    60,
    10,
    240,
    'seconds',
    'Time read each side of the event.',
  ),
  maxRows: whole('maxRows', 100, 10, 200, 'rows', 'Most rows saved for one alert.'),
  maxKilobytes: whole('maxKilobytes', 64, 8, 128, 'KiB', 'Most text saved for one alert.'),
  maxPerHour: whole('maxPerHour', 20, 0, 100, 'alerts', 'Most alerts given evidence in one hour.'),
  timeoutSeconds: whole('timeoutSeconds', 5, 1, 30, 'seconds', 'Longest wait for one log read.'),
  maxAttempts: whole('maxAttempts', 3, 1, 10, 'attempts', 'Tries after a stopped collection.'),
});
