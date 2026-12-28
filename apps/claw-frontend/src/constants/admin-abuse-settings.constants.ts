import type { BadgeProps } from '@/components/ui/badge';
import { AbuseSettingGroup } from '@/enums/abuse-setting-group.enum';
import { AbuseSettingKey } from '@/enums/abuse-setting-key.enum';
import { AbuseSettingKind } from '@/enums/abuse-setting-kind.enum';
import { AbuseSignalCode } from '@/enums/abuse-signal-code.enum';
import { AbuseSuspensionState } from '@/enums/abuse-suspension-state.enum';
import type { AbuseSettingField, AbuseSettingGroupDefinition } from '@/types/admin-abuse.types';

// Bounds and defaults mirror `apps/claw-auth-service/src/modules/abuse-defense/constants/
// abuse-defense.constants.ts`. The service reads an out-of-range value as the DEFAULT without any
// error, so a looser form would let an administrator "save" a number that silently does nothing.
// `admin-abuse-settings.constants.test.ts` fails when the two drift apart.

export const ABUSE_WINDOW_MINUTES_MIN = 1;
export const ABUSE_WINDOW_MINUTES_MAX = 1440;
export const ABUSE_THRESHOLD_MIN = 1;
export const ABUSE_THRESHOLD_MAX = 1_000_000;
export const ABUSE_SUSPENSION_MINUTES_MIN = 1;
export const ABUSE_SUSPENSION_MINUTES_MAX = 525_600;
export const ABUSE_ESCALATION_DAYS_MIN = 1;
export const ABUSE_ESCALATION_DAYS_MAX = 365;
/** 0 keeps the stored signals for ever. */
export const ABUSE_SIGNAL_RETENTION_DAYS_MIN = 0;
export const ABUSE_SIGNAL_RETENTION_DAYS_MAX = 3650;

/** A typed number: digits only, so `1e3`, `-1`, `1.5` and `+5` are refused. */
export const ABUSE_WHOLE_NUMBER_PATTERN = /^\d+$/u;
/** Short enough to round-trip through a number, so leading zeros can be dropped safely. */
export const ABUSE_CANONICAL_NUMBER_PATTERN = /^\d{1,15}$/u;

/** The two words the kill switch is stored as; anything else non-empty reads as OFF server-side. */
export const ABUSE_SWITCH_ON = 'true';
export const ABUSE_SWITCH_OFF = 'false';

/** Every setting the page edits, in render order inside its group. */
export const ABUSE_SETTING_FIELDS: ReadonlyArray<AbuseSettingField> = [
  {
    key: AbuseSettingKey.AUTO_SUSPEND_ENABLED,
    group: AbuseSettingGroup.SWITCH,
    kind: AbuseSettingKind.SWITCH,
    labelKey: 'adminAbuse.fields.enabled',
    helpKey: null,
    defaultValue: ABUSE_SWITCH_ON,
    min: null,
    max: null,
  },
  {
    key: AbuseSettingKey.WINDOW_MINUTES,
    group: AbuseSettingGroup.TRIGGERS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.windowMinutes',
    helpKey: 'adminAbuse.fields.windowMinutesHelp',
    defaultValue: '15',
    min: ABUSE_WINDOW_MINUTES_MIN,
    max: ABUSE_WINDOW_MINUTES_MAX,
  },
  {
    key: AbuseSettingKey.RATE_LIMIT_TRIPS,
    group: AbuseSettingGroup.TRIGGERS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.rateLimitTrips',
    helpKey: 'adminAbuse.fields.rateLimitTripsHelp',
    defaultValue: '300',
    min: ABUSE_THRESHOLD_MIN,
    max: ABUSE_THRESHOLD_MAX,
  },
  {
    key: AbuseSettingKey.FORBIDDEN_PROBES,
    group: AbuseSettingGroup.TRIGGERS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.forbiddenProbes',
    helpKey: 'adminAbuse.fields.forbiddenProbesHelp',
    defaultValue: '200',
    min: ABUSE_THRESHOLD_MIN,
    max: ABUSE_THRESHOLD_MAX,
  },
  {
    key: AbuseSettingKey.SSRF_REFUSALS,
    group: AbuseSettingGroup.TRIGGERS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.ssrfRefusals',
    helpKey: 'adminAbuse.fields.ssrfRefusalsHelp',
    defaultValue: '10',
    min: ABUSE_THRESHOLD_MIN,
    max: ABUSE_THRESHOLD_MAX,
  },
  {
    key: AbuseSettingKey.FIRST_SUSPENSION_MINUTES,
    group: AbuseSettingGroup.SUSPENSIONS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.firstSuspensionMinutes',
    helpKey: null,
    defaultValue: '60',
    min: ABUSE_SUSPENSION_MINUTES_MIN,
    max: ABUSE_SUSPENSION_MINUTES_MAX,
  },
  {
    key: AbuseSettingKey.SECOND_SUSPENSION_MINUTES,
    group: AbuseSettingGroup.SUSPENSIONS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.secondSuspensionMinutes',
    helpKey: null,
    defaultValue: '1440',
    min: ABUSE_SUSPENSION_MINUTES_MIN,
    max: ABUSE_SUSPENSION_MINUTES_MAX,
  },
  {
    key: AbuseSettingKey.THIRD_SUSPENSION_MINUTES,
    group: AbuseSettingGroup.SUSPENSIONS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.thirdSuspensionMinutes',
    helpKey: null,
    defaultValue: '10080',
    min: ABUSE_SUSPENSION_MINUTES_MIN,
    max: ABUSE_SUSPENSION_MINUTES_MAX,
  },
  {
    key: AbuseSettingKey.ESCALATION_WINDOW_DAYS,
    group: AbuseSettingGroup.SUSPENSIONS,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.escalationWindowDays',
    helpKey: 'adminAbuse.fields.escalationWindowDaysHelp',
    defaultValue: '30',
    min: ABUSE_ESCALATION_DAYS_MIN,
    max: ABUSE_ESCALATION_DAYS_MAX,
  },
  {
    key: AbuseSettingKey.SIGNAL_RETENTION_DAYS,
    group: AbuseSettingGroup.RETENTION,
    kind: AbuseSettingKind.INTEGER,
    labelKey: 'adminAbuse.fields.signalRetentionDays',
    helpKey: 'adminAbuse.fields.signalRetentionDaysHelp',
    defaultValue: '90',
    min: ABUSE_SIGNAL_RETENTION_DAYS_MIN,
    max: ABUSE_SIGNAL_RETENTION_DAYS_MAX,
  },
];

/** The cards, in render order: the kill switch first. */
export const ABUSE_SETTING_GROUPS: ReadonlyArray<AbuseSettingGroupDefinition> = [
  {
    group: AbuseSettingGroup.SWITCH,
    titleKey: 'adminAbuse.groups.switchTitle',
    descriptionKey: 'adminAbuse.groups.switchDescription',
  },
  {
    group: AbuseSettingGroup.TRIGGERS,
    titleKey: 'adminAbuse.groups.triggersTitle',
    descriptionKey: 'adminAbuse.groups.triggersDescription',
  },
  {
    group: AbuseSettingGroup.SUSPENSIONS,
    titleKey: 'adminAbuse.groups.suspensionsTitle',
    descriptionKey: 'adminAbuse.groups.suspensionsDescription',
  },
  {
    group: AbuseSettingGroup.RETENTION,
    titleKey: 'adminAbuse.groups.retentionTitle',
    descriptionKey: 'adminAbuse.groups.retentionDescription',
  },
];

/** Validation copy: the same sentence the Sign-up protection page uses for a number out of range. */
export const ABUSE_SETTING_ERROR_KEYS = {
  integer: 'adminSecurity.errors.integerRange',
} as const;

/** Under every number field: the default and the range the server accepts. */
export const ABUSE_DEFAULT_AND_RANGE_KEY = 'adminAbuse.fields.defaultAndRange';

/** Placeholder of an empty number field: the server's default, which an empty value restores. */
export const ABUSE_DEFAULT_PLACEHOLDER_KEY = 'adminSecurity.fields.defaultPlaceholder';

/** The line under the kill switch, by its state. */
export const ABUSE_SWITCH_STATE_KEYS = {
  on: 'adminAbuse.fields.enabledOn',
  off: 'adminAbuse.fields.enabledOff',
} as const;

/** The badge on a suspension row: running (loud), lifted by an administrator, or served in full. */
export const ABUSE_SUSPENSION_STATE_LABEL_KEYS: Readonly<Record<AbuseSuspensionState, string>> = {
  [AbuseSuspensionState.ACTIVE]: 'adminAbuse.history.active',
  [AbuseSuspensionState.LIFTED]: 'adminAbuse.history.lifted',
  [AbuseSuspensionState.SERVED]: 'adminAbuse.history.served',
};

export const ABUSE_SUSPENSION_STATE_BADGE_VARIANTS: Readonly<
  Record<AbuseSuspensionState, BadgeProps['variant']>
> = {
  [AbuseSuspensionState.ACTIVE]: 'destructive',
  [AbuseSuspensionState.LIFTED]: 'secondary',
  [AbuseSuspensionState.SERVED]: 'outline',
};

/** The signal codes this client can name, in the order evidence is listed. */
export const ABUSE_KNOWN_SIGNAL_CODES: ReadonlyArray<AbuseSignalCode> =
  Object.values(AbuseSignalCode);

/** What an administrator reads for each signal code (a code this client does not know shows as is). */
export const ABUSE_SIGNAL_LABEL_KEYS: Readonly<Record<AbuseSignalCode, string>> = {
  [AbuseSignalCode.RATE_LIMIT_TRIPPED]: 'adminAbuse.history.codes.RATE_LIMIT_TRIPPED',
  [AbuseSignalCode.FORBIDDEN_PROBE]: 'adminAbuse.history.codes.FORBIDDEN_PROBE',
  [AbuseSignalCode.SSRF_REFUSED]: 'adminAbuse.history.codes.SSRF_REFUSED',
  [AbuseSignalCode.TOKEN_REUSE]: 'adminAbuse.history.codes.TOKEN_REUSE',
  [AbuseSignalCode.BANNED_DEVICE_SIGNIN]: 'adminAbuse.history.codes.BANNED_DEVICE_SIGNIN',
  [AbuseSignalCode.ATTACK_BLOCK]: 'adminAbuse.history.codes.ATTACK_BLOCK',
};
