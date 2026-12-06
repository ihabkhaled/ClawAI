import type { WatchdogFindingDocument } from '../../auto-action/types';

// Re-exported so the rest of `src/alerting/` imports the finding shape from one place. This is
// the ACTUAL persisted `watchdog_findings` document (see
// `src/ai-analysis/findings-repository.ts`'s `toWatchdogFindingDocument`): `summary` carries the
// AI's explanation and `isLikelyRealThreat` lives inside `evidence`, not as a top-level field.
// `auto-action/types.ts` already depends on this exact shape; importing it here (read-only, type
// positions only) keeps alerting in lockstep with it instead of risking a silently-drifted copy.
export type { WatchdogFindingDocument };

/** `recommendedAction` values the AI-analysis verdict can carry. */
export type RecommendedAction = 'none' | 'alert' | 'auto-act';

/** The two recommended actions alerting ever reacts to. 'none' never reaches this module. */
export type QualifyingRecommendedAction = 'alert' | 'auto-act';

export type AlertSeverity = 'high' | 'low';

export type AlertStatus = 'pending' | 'emailed' | 'digesting' | 'digested';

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
