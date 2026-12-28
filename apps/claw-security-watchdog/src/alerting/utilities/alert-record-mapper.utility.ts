import { createHash } from 'node:crypto';
import {
  WATCHDOG_ALERT_EVENT_FINDING_ID_PREFIX,
  WATCHDOG_MONITORING_GAP_KINDS,
} from '../constants/alerting.constants';
import { toCampaignStart, toPublicCampaign } from '../../campaign/campaign';
import { toEvidenceView } from '../../explorer/alert-detail';
import type { OwnPassActor } from '../../own-pass/own-pass.types';
import { effectiveKind } from '../../explorer/classify-verdict';
import {
  isAttackOutcome,
  outcomeClassOf,
  type AttackOutcome,
} from '../../outcome/attack-outcome.constants';
import { classifyAlertSeverity, isQualifyingAction } from './alert-severity.utility';
import type {
  AlertCategory,
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogAlertSummary,
  WatchdogEvent,
  WatchdogFindingDocument,
} from '../types/alerting.types';

/**
 * `evidence` on a `watchdog_findings` document is typed `unknown` (its shape is the AI-analysis
 * pipeline's own internal detail — see `findings-repository.ts`'s `toWatchdogFindingDocument`),
 * but that function does currently nest `isLikelyRealThreat` inside it. Read defensively: a
 * missing or differently-shaped `evidence` degrades to "unknown", never a thrown error.
 */
export function extractIsLikelyRealThreat(evidence: unknown): boolean | null {
  if (typeof evidence !== 'object' || evidence === null) {
    return null;
  }
  const value = (evidence as Record<string, unknown>)['isLikelyRealThreat'];
  return typeof value === 'boolean' ? value : null;
}

/**
 * Builds the input `WatchdogAlertStore.createIfNew` persists from a raw finding, or null when
 * the finding's `recommendedAction` is 'none' (never reaches alerting at all).
 */
export function toAlertRecordInput(
  finding: WatchdogFindingDocument,
): WatchdogAlertRecordInput | null {
  if (!isQualifyingAction(finding.recommendedAction)) {
    return null;
  }
  const severity = classifyAlertSeverity({
    recommendedAction: finding.recommendedAction,
    confidence: finding.confidence,
  });
  return {
    findingId: finding.id,
    recommendedAction: finding.recommendedAction,
    severity,
    explanation: finding.summary,
    confidence: finding.confidence,
    isLikelyRealThreat: extractIsLikelyRealThreat(finding.evidence),
    domain: finding.domain,
    source: finding.source,
    detectedAt: finding.detectedAt,
  };
}

export function eventOutcome(event: WatchdogEvent): AttackOutcome | null {
  const value = event.rawEvidence['outcome'];
  return isAttackOutcome(value) ? value : null;
}

/**
 * What makes two events the same thing. For a request: its kind, method, path, outcome CLASS and
 * whether it is a confirmed threat, so
 * the size or status inside the summary does not split it and a served request never joins a refused
 * one. For everything else: the summary.
 */
function eventIdentity(event: WatchdogEvent): string[] {
  const outcome = eventOutcome(event);
  const evidence = event.rawEvidence['evidence'];
  if (outcome === null || typeof evidence !== 'object' || evidence === null) return [event.summary];
  const { method, path } = evidence as { method?: unknown; path?: unknown };
  if (typeof method !== 'string' || typeof path !== 'string') return [event.summary];
  const identity = [effectiveKind(event.rawEvidence), outcomeClassOf(outcome), method, path];
  // The same request can be judged worse (a second signature in a header): that one must still email.
  return event.severity === 'confirmed-threat' ? [...identity, event.severity] : identity;
}

/** One key per (domain, source, identity): identical events collapse onto one alert. */
export function eventDedupeKey(event: WatchdogEvent): string {
  return createHash('sha256')
    .update(JSON.stringify([event.domain, event.source, ...eventIdentity(event)]))
    .digest('hex');
}

/**
 * A monitoring gap (a watcher declared itself blind, config unreadable) vs a detection. Tamper signals
 * from the self-protection source (broken log chain, a watcher silenced) are ALWAYS threats.
 */
export function classifyEventCategory(event: WatchdogEvent): AlertCategory {
  const kind = event.rawEvidence['kind'];
  const isGapKind =
    typeof kind === 'string' && (WATCHDOG_MONITORING_GAP_KINDS as readonly string[]).includes(kind);
  return isGapKind ? 'monitoring-gap' : 'threat';
}

/**
 * Builds the alert input for one event, or null for 'info' / an unparseable timestamp.
 * confirmed-threat is HIGH (immediate email), suspicious is LOW (digest). A suspicious request that
 * got no content also carries a campaign, so one attack run becomes one alert. An event labelled as
 * our own work joins no campaign and keeps a separate identity per actor.
 */
export function toEventAlertInput(
  event: WatchdogEvent,
  ownWorkActor: OwnPassActor | null = null,
): WatchdogAlertRecordInput | null {
  if (event.severity === 'info') {
    return null;
  }
  const seenAt = new Date(event.detectedAt);
  if (Number.isNaN(seenAt.getTime())) {
    return null;
  }
  const confirmed = event.severity === 'confirmed-threat';
  const dedupeKey =
    ownWorkActor === null
      ? eventDedupeKey(event)
      : `own-work:${ownWorkActor}:${eventDedupeKey(event)}`;
  const kind = effectiveKind(event.rawEvidence);
  const outcome = eventOutcome(event);
  const campaignStart =
    ownWorkActor === null ? toCampaignStart(event, kind, outcome, seenAt) : null;
  const evidence = toEvidenceView(event.rawEvidence);
  // A campaign is found by family, address, path and time, so its id only has to be unique.
  const findingKey = campaignStart === null ? dedupeKey : `${dedupeKey}:${event.id}`;
  return {
    ...campaignStart,
    ...(ownWorkActor === null ? {} : { ownWorkActor }),
    ...(kind === '' ? {} : { kind }),
    ...(evidence?.probeFamily === undefined ? {} : { probeFamily: evidence.probeFamily }),
    ...(outcome === null ? {} : { outcome, outcomeCounts: { [outcome]: 1 } }),
    findingId: `${WATCHDOG_ALERT_EVENT_FINDING_ID_PREFIX}${findingKey}`,
    recommendedAction: 'alert',
    severity: confirmed ? 'high' : 'low',
    explanation: event.summary,
    confidence: confirmed ? 1 : 0.5,
    isLikelyRealThreat: confirmed ? true : null,
    domain: event.domain,
    source: event.source,
    detectedAt: seenAt,
    dedupeKey,
    occurrenceCount: 1,
    firstSeenAt: seenAt,
    lastSeenAt: seenAt,
    lastEventId: event.id,
    category: classifyEventCategory(event),
  };
}

/** Projects a stored Mongo document to the plain object the API and email layers use. */
export function toAlertSummary(document: WatchdogAlertRecordDocument): WatchdogAlertSummary {
  return {
    id: document._id,
    findingId: document.findingId,
    recommendedAction: document.recommendedAction,
    severity: document.severity,
    explanation: document.explanation,
    confidence: document.confidence,
    isLikelyRealThreat: document.isLikelyRealThreat,
    domain: document.domain,
    source: document.source,
    detectedAt: document.detectedAt,
    status: document.status,
    emailSentAt: document.emailSentAt,
    digestBatchId: document.digestBatchId,
    acknowledged: document.acknowledged,
    acknowledgedAt: document.acknowledgedAt,
    acknowledgedByUserId: document.acknowledgedByUserId,
    createdAt: document.createdAt,
    ...(document.occurrenceCount === undefined
      ? {}
      : { occurrenceCount: document.occurrenceCount }),
    ...(document.firstSeenAt === undefined ? {} : { firstSeenAt: document.firstSeenAt }),
    ...(document.category === undefined ? {} : { category: document.category }),
    ...(document.resolvedReason === undefined ? {} : { resolvedReason: document.resolvedReason }),
    ...(document.lastSeenAt === undefined ? {} : { lastSeenAt: document.lastSeenAt }),
    ...(document.kind === undefined ? {} : { kind: document.kind }),
    ...(document.outcome === undefined ? {} : { outcome: document.outcome }),
    ...(document.outcomeCounts === undefined ? {} : { outcomeCounts: document.outcomeCounts }),
    ...(document.ownWorkActor === undefined ? {} : { ownWorkActor: document.ownWorkActor }),
    ...(document.campaign === undefined ? {} : { campaign: toPublicCampaign(document.campaign) }),
    ...(document.probeFamily === undefined
      ? {}
      : { evidence: { probeFamily: document.probeFamily } }),
  };
}
