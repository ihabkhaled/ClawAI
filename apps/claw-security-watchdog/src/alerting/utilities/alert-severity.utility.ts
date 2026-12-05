import {
  WATCHDOG_ALERT_HIGH_CONFIDENCE_THRESHOLD,
  WATCHDOG_ALERT_QUALIFYING_ACTIONS,
} from '../constants/alerting.constants';
import type {
  AlertSeverity,
  QualifyingRecommendedAction,
  RecommendedAction,
} from '../types/alerting.types';

/** Narrows a raw `recommendedAction` string to the two values alerting reacts to. */
export function isQualifyingAction(
  action: RecommendedAction,
): action is QualifyingRecommendedAction {
  return (WATCHDOG_ALERT_QUALIFYING_ACTIONS as readonly string[]).includes(action);
}

/**
 * Pure severity classifier. 'auto-act' is always HIGH; 'alert' is HIGH only at or above the
 * confidence threshold, else LOW (digested). Never called for 'none' — callers filter with
 * `isQualifyingAction` first.
 */
export function classifyAlertSeverity(finding: {
  recommendedAction: QualifyingRecommendedAction;
  confidence: number;
}): AlertSeverity {
  if (finding.recommendedAction === 'auto-act') {
    return 'high';
  }
  return finding.confidence >= WATCHDOG_ALERT_HIGH_CONFIDENCE_THRESHOLD ? 'high' : 'low';
}
