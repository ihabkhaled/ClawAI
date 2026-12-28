import type { WatchdogActionOutcome } from '@/enums/watchdog-action-outcome.enum';
import type { WatchdogDomain } from '@/enums/watchdog-domain.enum';
import type { WatchdogHeartbeatStatus } from '@/enums/watchdog-heartbeat-status.enum';
import type { WatchdogSeverity } from '@/enums/watchdog-severity.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogAlertDetailController } from './watchdog-attack.types';
import type { WatchdogCampaign, WatchdogProbeFamily } from './watchdog-campaign.types';

/**
 * `GET /admin/watchdog/alerts` — unread alerts only; acknowledging one removes it from this list.
 * `explanation` is the detector's own summary string; no AI writes it today.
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
  /** `incident` | `attack` | `posture` | `operational` | `activity`. */
  verdict?: string | null;
  kind?: string | null;
  /** The address the alert is about, when it has one. */
  source?: string | null;
  /** What the server answered (`served`, `refused`, ...). Absent on alerts that never recorded it. */
  outcome?: string | null;
  /** Occurrences per outcome word. */
  outcomeCounts?: Record<string, number>;
  /** Set when the alert groups a whole attack run. */
  campaign?: WatchdogCampaign;
  /** The known probe set, from the evidence. */
  probeFamily?: WatchdogProbeFamily;
  /** Set once acknowledged, when the service sends it. */
  acknowledgedAt?: string | null;
  /** Set when a signed pass says the alert is our own work: who did it (`claude`, `deploy`, ...). */
  ownWorkActor?: string;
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
  /** Severity class of the watcher's current state (`low` | `medium` | `high` | `critical`). */
  severity?: string | null;
  /** How often the watcher is expected to report, in seconds; null when it has no fixed rhythm. */
  intervalSeconds?: number | null;
};

/** One row of the heartbeat strip: the server's heartbeat merged onto the fixed domain list. */
export type WatchdogHeartbeatRow = {
  domain: WatchdogDomain;
  status: WatchdogHeartbeatStatus;
  reason: string | null;
  message: string;
  lastHeartbeatAt: string | null;
  severity: string | null;
  intervalSeconds: number | null;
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
  /** Who acted: `auto-action`, `fail2ban` or `host`. Absent on rows written before the field existed. */
  source?: string | null;
  /** What the action was aimed at (for example the banned IP). */
  target?: string | null;
};

export type WatchdogAlertRowProps = {
  alert: WatchdogAlert;
  onAcknowledge: (id: string) => void;
  isAcknowledging: boolean;
  disabled: boolean;
  t: TranslateFunction;
  isExpanded?: boolean;
  /** Given by the alerts list; without it the row has no detail toggle. */
  onToggle?: (id: string) => void;
  /** Bulk acknowledge: without it the row has no checkbox. */
  selection?: { isSelected: boolean; onToggle: (id: string) => void };
  /** The full detail of the expanded alert; without it only the list fields are shown. */
  detail?: WatchdogAlertDetailController;
};

export type WatchdogOwnWorkBadgeProps = {
  actor: string | undefined;
  t: TranslateFunction;
};

export type WatchdogAlertDetailProps = {
  alert: WatchdogAlert;
  id: string;
  t: TranslateFunction;
  detail?: WatchdogAlertDetailController;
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

export type UseAdminWatchdogHeartbeatsResult = {
  rows: WatchdogHeartbeatRow[];
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};
