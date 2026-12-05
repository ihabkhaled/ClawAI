import type { WatchdogActionOutcome } from '@/enums/watchdog-action-outcome.enum';
import type { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import type { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogSeverity } from '@/enums/watchdog-severity.enum';

import type { TranslateFunction } from './i18n.types';

/**
 * `GET /admin/watchdog/alerts` — unread alerts only; acknowledging one removes it from this list.
 * `explanation` is the AI-generated plain-language sentence the operator reads (never the raw log line).
 * This shape is a contract the frontend depends on; apps/claw-security-watchdog owns the backend route.
 */
export type WatchdogAlert = {
  id: string;
  domain: WatchdogDomain;
  severity: WatchdogSeverity;
  explanation: string;
  createdAt: string;
};

/** `POST /admin/watchdog/alerts/:id/ack` — returns the row so the client can confirm the id it acked. */
export type WatchdogAlertAckResult = {
  id: string;
  acknowledgedAt: string;
};

/**
 * One row of `GET /admin/watchdog/heartbeats` — the last event the service recorded for a domain, from
 * `watchdog_events`. `lastSeenAt: null` means the domain has never reported. Not yet built on the backend
 * at the time this page shipped; the frontend defines this shape for the alerting agent's endpoint to match,
 * and treats a domain missing from the response the same as `lastSeenAt: null`.
 */
export type WatchdogHeartbeat = {
  domain: WatchdogDomain;
  lastSeenAt: string | null;
};

/** One row of the heartbeat strip, after merging the server's heartbeats with the fixed domain list and
 * deriving a status from `lastSeenAt` (see `utilities/watchdog-heartbeat.utility.ts`). */
export type WatchdogHeartbeatRow = {
  domain: WatchdogDomain;
  lastSeenAt: string | null;
  status: WatchdogHeartbeatStatus;
};

/**
 * One row of `GET /admin/watchdog/actions` — what the auto-action pipeline did, or would have done under
 * `dryRun`. `description` is the plain-language account of the action, the same way `explanation` is for an
 * alert. `actionType` is a stable backend code (e.g. `RESTART_CONTAINER`), shown as-is: never guessed at or
 * relabeled in the browser.
 */
export type WatchdogAction = {
  id: string;
  domain: WatchdogDomain;
  actionType: string;
  description: string;
  dryRun: boolean;
  outcome: WatchdogActionOutcome;
  createdAt: string;
};

export type ListWatchdogActionsQuery = {
  limit?: number;
};

export type WatchdogAlertRowProps = {
  alert: WatchdogAlert;
  onAcknowledge: (id: string) => void;
  isAcknowledging: boolean;
  disabled: boolean;
  t: TranslateFunction;
};

export type WatchdogHeartbeatStripProps = {
  rows: WatchdogHeartbeatRow[];
  t: TranslateFunction;
};

export type WatchdogActionRowProps = {
  action: WatchdogAction;
  t: TranslateFunction;
};

export type UseAdminWatchdogAlertsResult = {
  alerts: WatchdogAlert[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
  acknowledgingId: string | null;
  onAcknowledge: (id: string) => void;
};

export type UseAdminWatchdogHeartbeatsResult = {
  rows: WatchdogHeartbeatRow[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type UseAdminWatchdogActionsResult = {
  actions: WatchdogAction[];
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type UseAdminSecurityWatchdogPageResult = {
  t: TranslateFunction;
  canAcknowledge: boolean;
  alerts: UseAdminWatchdogAlertsResult;
  heartbeats: UseAdminWatchdogHeartbeatsResult;
  actions: UseAdminWatchdogActionsResult;
};
