import { createHash } from 'node:crypto';
import {
  WATCHDOG_ALERT_EVENT_FINDING_ID_PREFIX,
  WATCHDOG_MONITORING_GAP_KINDS,
} from '../constants/alerting.constants';
import { effectiveKind } from '../../explorer/classify-verdict';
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

/** One key per (domain, source, summary): identical events collapse onto one alert. */
export function eventDedupeKey(event: WatchdogEvent): string {
  return createHash('sha256')
    .update(JSON.stringify([event.domain, event.source, event.summary]))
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
 * confirmed-threat is HIGH (immediate email), suspicious is LOW (digest).
 */
export function toEventAlertInput(event: WatchdogEvent): WatchdogAlertRecordInput | null {
  if (event.severity === 'info') {
    return null;
  }
  const seenAt = new Date(event.detectedAt);
  if (Number.isNaN(seenAt.getTime())) {
    return null;
  }
  const confirmed = event.severity === 'confirmed-threat';
  const dedupeKey = eventDedupeKey(event);
  const kind = effectiveKind(event.rawEvidence);
  return {
    ...(kind === '' ? {} : { kind }),
    findingId: `${WATCHDOG_ALERT_EVENT_FINDING_ID_PREFIX}${dedupeKey}`,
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
  };
}
