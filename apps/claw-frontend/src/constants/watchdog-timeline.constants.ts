import { WatchdogTimelineEntryType } from '@/enums/watchdog-timeline-entry.enum';

export const WATCHDOG_TIMELINE_PAGE_SIZE = 25;

export const WATCHDOG_TIMELINE_BAN_KINDS: readonly string[] = [
  'fail2ban-ban',
  'fail2ban-unban',
  'fail2ban-ban-burst',
  'fail2ban-unban-burst',
  'fail2ban-ban-spike',
];

/** Event kinds about somebody signing in, or trying to. */
export const WATCHDOG_TIMELINE_SIGN_IN_KINDS: readonly string[] = [
  'auth-failure-burst',
  'auth-failure-burst-then-success',
  'credential-attack-succeeded',
  'auth-compromise-ssh-root',
  'auth-compromise-ssh-user',
  'auth-ssh-new-source',
  'host-ssh-login',
  'repeated-auth-failure',
];

export const WATCHDOG_TIMELINE_TYPE_LABEL_KEYS: Readonly<
  Record<WatchdogTimelineEntryType, string>
> = {
  [WatchdogTimelineEntryType.REQUEST]: 'adminWatchdog.address.timeline.type.request',
  [WatchdogTimelineEntryType.ALERT]: 'adminWatchdog.address.timeline.type.alert',
  [WatchdogTimelineEntryType.BAN]: 'adminWatchdog.address.timeline.type.ban',
  [WatchdogTimelineEntryType.SIGN_IN]: 'adminWatchdog.address.timeline.type.signIn',
  [WatchdogTimelineEntryType.OTHER]: 'adminWatchdog.address.timeline.type.other',
};
