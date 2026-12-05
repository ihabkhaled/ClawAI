import { classifyAlertSeverity, isQualifyingAction } from './alert-severity.utility';
import type {
  WatchdogAlertRecordDocument,
  WatchdogAlertRecordInput,
  WatchdogAlertSummary,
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
  };
}
