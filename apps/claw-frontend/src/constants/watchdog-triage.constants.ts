import { WatchdogResolution } from '@/enums/watchdog-resolution.enum';
import { WatchdogSuppressionStatus } from '@/enums/watchdog-suppression-status.enum';

/* The caps are the watchdog service's own (src/triage/triage.constants.ts). */
export const WATCHDOG_NOTE_MAX_LENGTH = 1000;
export const WATCHDOG_REASON_MAX_LENGTH = 500;
export const WATCHDOG_SUPPRESSION_FIELD_MAX_LENGTH = 200;
export const WATCHDOG_SUPPRESSION_MAX_DAYS = 90;
/** The kind the service accepts for a suppression rule. */
export const WATCHDOG_SUPPRESSION_KIND_PATTERN = /^[a-z0-9][a-z0-9+_-]{0,99}$/u;
export const WATCHDOG_BULK_ACK_MAX_IDS = 200;

export const WATCHDOG_SNOOZE_PRESETS: ReadonlyArray<{ minutes: number; labelKey: string }> = [
  { minutes: 60, labelKey: 'adminWatchdog.triage.snooze.hour1' },
  { minutes: 240, labelKey: 'adminWatchdog.triage.snooze.hours4' },
  { minutes: 1440, labelKey: 'adminWatchdog.triage.snooze.day1' },
  { minutes: 4320, labelKey: 'adminWatchdog.triage.snooze.days3' },
  { minutes: 10_080, labelKey: 'adminWatchdog.triage.snooze.week1' },
];

export const WATCHDOG_RESOLUTION_LABEL_KEYS: Readonly<Record<WatchdogResolution, string>> = {
  [WatchdogResolution.FALSE_POSITIVE]: 'adminWatchdog.triage.resolve.isFalsePositive',
  [WatchdogResolution.HANDLED]: 'adminWatchdog.triage.resolve.isHandled',
};

export const WATCHDOG_SUPPRESSION_STATUS_LABEL_KEYS: Readonly<
  Record<WatchdogSuppressionStatus, string>
> = {
  [WatchdogSuppressionStatus.ACTIVE]: 'adminWatchdog.triage.suppressions.active',
  [WatchdogSuppressionStatus.EXPIRED]: 'adminWatchdog.triage.suppressions.expired',
  [WatchdogSuppressionStatus.REVOKED]: 'adminWatchdog.triage.suppressions.revoked',
};

export const WATCHDOG_EMPTY_SUPPRESSION_DRAFT = {
  kind: '',
  source: '',
  pathPrefix: '',
  reason: '',
  days: '30',
} as const;
