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
  /** Delivery status: `stored` = kept here, no email because email is off; `email-failed` = the mail did not go out. */
  status?: string;
  /** How many times the same alert fired; absent or 1 for a single occurrence. */
  occurrenceCount?: number;
  firstSeenAt?: string;
  lastSeenAt?: string;
};

/** `POST /admin/watchdog/alerts/:id/ack` — returns the row so the client can confirm the id it acked. */
export type WatchdogAlertAckResult = {
  id: string;
  acknowledgedAt: string;
};

/**
 * One row of `GET /admin/watchdog/heartbeats` (bare array, one row per dashboard domain), served by
 * apps/claw-security-watchdog through nginx. `state` is the service's own verdict, already uppercased by the
 * repository (`ACTIVE` | `IDLE` | `SILENCED`); `reason` is a machine code (docker-unreachable, feed-not-wired,
 * heartbeat-stale, never-reported, ...) and `message` the human sentence. A domain missing from the response
 * is UNKNOWN, never healthy.
 */
export type WatchdogHeartbeat = {
  domain: WatchdogDomain;
  state: string;
  reason: string | null;
  message: string;
  lastHeartbeatAt: string | null;
  lastEventAt: string | null;
};

/** One row of the heartbeat strip: the server's heartbeat merged onto the fixed domain list. */
export type WatchdogHeartbeatRow = {
  domain: WatchdogDomain;
  status: WatchdogHeartbeatStatus;
  reason: string | null;
  message: string;
  lastHeartbeatAt: string | null;
};

/** A failed request, explained: an i18n key plus the HTTP status and service error code for the operator. */
export type WatchdogLoadError = {
  messageKey: string;
  detail: string;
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

export type WatchdogNotMonitoringNoticeProps = {
  /** True when alerts are listed below, so the title must not say "No alerts". */
  hasAlerts: boolean;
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
  error: WatchdogLoadError | null;
  retry: () => void;
  acknowledgingId: string | null;
  onAcknowledge: (id: string) => void;
};

export type UseAdminWatchdogHeartbeatsResult = {
  rows: WatchdogHeartbeatRow[];
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};

export type UseAdminWatchdogActionsResult = {
  actions: WatchdogAction[];
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};

export type UseAdminSecurityWatchdogPageResult = {
  t: TranslateFunction;
  canAcknowledge: boolean;
  alerts: UseAdminWatchdogAlertsResult;
  heartbeats: UseAdminWatchdogHeartbeatsResult;
  actions: UseAdminWatchdogActionsResult;
};
