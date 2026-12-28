import type { WatchdogFindingDocument } from '../../auto-action/types';
import type { AttackOutcome } from '../../outcome/attack-outcome.constants';
import type { OwnPassActor } from '../../own-pass/own-pass.types';

export type OutcomeCounts = Partial<Record<AttackOutcome, number>>;

// Re-exported so the rest of `src/alerting/` imports the finding shape from one place. This is
// the ACTUAL persisted `watchdog_findings` document (see
// `src/ai-analysis/findings-repository.ts`'s `toWatchdogFindingDocument`): `summary` carries the
// AI's explanation and `isLikelyRealThreat` lives inside `evidence`, not as a top-level field.
// `auto-action/types.ts` already depends on this exact shape; importing it here (read-only, type
// positions only) keeps alerting in lockstep with it instead of risking a silently-drifted copy.
export type { WatchdogFindingDocument };
export type { WatchdogEvent } from '../../shared/event-bus';

/** `recommendedAction` values the AI-analysis verdict can carry. */
export type RecommendedAction = 'none' | 'alert' | 'auto-act';

/** The two recommended actions alerting ever reacts to. 'none' never reaches this module. */
export type QualifyingRecommendedAction = 'alert' | 'auto-act';

export type AlertCategory = 'monitoring-gap' | 'threat';

export type AlertSeverity = 'high' | 'low';

/**
 * `stored`: kept on the dashboard but NO email was sent (email disabled / not configured).
 * `email-failed`: an immediate send was attempted and threw. Only `emailed` / `digested` mean a
 * message really left.
 */
export type AlertStatus =
  'pending' | 'emailed' | 'digesting' | 'digested' | 'stored' | 'email-failed';

/** One attack run: the requests of one family from one address, or the same probe from many. */
export interface AlertCampaign {
  /** The probe family id, or the detector kind when the request matched no known family. */
  family: string;
  requests: number;
  /** Distinct paths, at most 20. */
  paths: string[];
  /** Stored up to 1000; the API and emails show at most 20. */
  sources: string[];
  sourceCount: number;
  startedAt: Date;
  lastAt: Date;
  /** Every request was refused at the edge: no email of its own, hidden from the main list. */
  noise: boolean;
}

/** What `WatchdogAlertStore.createIfNew` persists for a newly-seen qualifying finding. */
export interface WatchdogAlertRecordInput {
  findingId: string;
  recommendedAction: QualifyingRecommendedAction;
  severity: AlertSeverity;
  explanation: string;
  confidence: number;
  isLikelyRealThreat: boolean | null;
  domain: string | null;
  source: string | null;
  detectedAt: Date | null;
  /**
   * Event-sourced alerts only (absent on finding-sourced rows, so old rows and the dashboard
   * reader stay valid): the (domain, source, summary) hash identical events collapse onto, how
   * many events were folded in, when the first/last one was detected, and the last folded event.
   */
  dedupeKey?: string;
  occurrenceCount?: number;
  firstSeenAt?: Date;
  lastSeenAt?: Date;
  lastEventId?: string;
  /** 'monitoring-gap' alerts auto-resolve when quiet; 'threat' alerts never do. */
  category?: AlertCategory;
  /** The event's detector kind, kept so the verdict survives the event's retention. Absent on old rows. */
  kind?: string;
  /** HTTP findings only: what the server answered to the last request folded into this alert. */
  outcome?: AttackOutcome;
  /** How many folded requests had each outcome, so one served request among many refusals still shows. */
  outcomeCounts?: OutcomeCounts;
  /** Grouped requests only. Absent on break-outs, non-request alerts and old rows. */
  campaign?: AlertCampaign;
  /**
   * A signed own-work pass covers this event: the alert is kept and listed, never sent. Such an
   * alert has its own dedupe key, so an event no pass covers can never fold into it.
   */
  ownWorkActor?: OwnPassActor;
  /** What the campaign sentence calls the run. */
  campaignLabel?: string;
  /** The known probe set of the first request, kept so list rows can name its CVE ids. */
  probeFamily?: AlertProbeFamily;
}

export interface AlertProbeFamily {
  id: string;
  name: string;
  cves: string[];
}

/** The Mongo document this module's own `watchdog_alerts` collection stores. */
export interface WatchdogAlertRecordDocument extends WatchdogAlertRecordInput {
  _id: string;
  status: AlertStatus;
  emailSentAt: Date | null;
  digestBatchId: string | null;
  acknowledged: boolean;
  acknowledgedAt: Date | null;
  acknowledgedByUserId: string | null;
  createdAt: Date;
  /** Set by the auto-resolve sweep ('not-seen-for-6h'); cleared when the alert recurs. */
  resolvedReason?: string | null;
  /** `stored` because a suppression rule covered it; an event no rule covers makes it pending again. */
  suppressed?: boolean;
  /** Over the hourly message budget: waits as `pending` for the next summary message. */
  emailHeld?: boolean;
}

/** Result of folding one event into its alert: `created` is true only for the first occurrence. */
export interface WatchdogEventAlertOutcome {
  document: WatchdogAlertRecordDocument;
  created: boolean;
  /** True when a recurrence reopened an acknowledged alert: it may notify again. */
  reopened: boolean;
  /** True when the event added an address the campaign alert did not hold yet. */
  joinedSource?: boolean;
}

/** The API/email-facing view of a stored alert — a plain object, never a raw Mongo document. */
export interface WatchdogAlertSummary {
  id: string;
  findingId: string;
  recommendedAction: QualifyingRecommendedAction;
  severity: AlertSeverity;
  explanation: string;
  confidence: number;
  isLikelyRealThreat: boolean | null;
  domain: string | null;
  source: string | null;
  detectedAt: Date | null;
  status: AlertStatus;
  emailSentAt: Date | null;
  digestBatchId: string | null;
  acknowledged: boolean;
  acknowledgedAt: Date | null;
  acknowledgedByUserId: string | null;
  createdAt: Date;
  occurrenceCount?: number;
  firstSeenAt?: Date;
  lastSeenAt?: Date;
  category?: AlertCategory;
  resolvedReason?: string | null;
  kind?: string;
  outcome?: AttackOutcome;
  outcomeCounts?: OutcomeCounts;
  campaign?: AlertCampaign;
  ownWorkActor?: OwnPassActor;
  evidence?: { probeFamily: AlertProbeFamily };
}

/**
 * The caller shape this module's framework-free HTTP layer puts together after verifying a
 * Bearer token. Mirrors `@claw/shared-types`' `AuthenticatedUser` narrowly (this service has no
 * NestJS layer — see CLAUDE.md — so that type's `UserRole` enum and session fields are not all
 * reachable here without pulling in Nest-coupled code; see `http/verify-admin-token.utility.ts`).
 */
export interface AuthenticatedAdmin {
  id: string;
  email: string;
  role: string;
  /** The session the token belongs to, which auth-service can say was revoked. */
  sessionId: string;
  /** The token was minted while the account still has to change its password. */
  mustChangePassword: boolean;
}
