import {
  WATCHDOG_SUPPRESSION_KIND_PATTERN,
  WATCHDOG_SUPPRESSION_MAX_DAYS,
} from '@/constants/watchdog-triage.constants';
import { WatchdogSuppressionStatus } from '@/enums/watchdog-suppression-status.enum';
import type {
  WatchdogNewSuppression,
  WatchdogSuppression,
  WatchdogSuppressionDraft,
} from '@/types/watchdog-triage.types';

/** Revoked wins over expired; a date that cannot be read counts as still active, never as gone. */
export function getWatchdogSuppressionStatus(
  rule: WatchdogSuppression,
  now: number = Date.now(),
): WatchdogSuppressionStatus {
  if (rule.revokedAt !== null) {
    return WatchdogSuppressionStatus.REVOKED;
  }
  return Date.parse(rule.expiresAt) <= now
    ? WatchdogSuppressionStatus.EXPIRED
    : WatchdogSuppressionStatus.ACTIVE;
}

/** The request body for a draft, or null while the service would refuse it. Empty scope fields are left out. */
export function toWatchdogNewSuppression(
  draft: WatchdogSuppressionDraft,
): WatchdogNewSuppression | null {
  const kind = draft.kind.trim();
  const reason = draft.reason.trim();
  const source = draft.source.trim();
  const pathPrefix = draft.pathPrefix.trim();
  const days = Number(draft.days);
  const validDays = Number.isInteger(days) && days >= 1 && days <= WATCHDOG_SUPPRESSION_MAX_DAYS;
  const validKind = WATCHDOG_SUPPRESSION_KIND_PATTERN.test(kind);
  const validPath = pathPrefix === '' || pathPrefix.startsWith('/');
  if (!validKind || !validPath || reason === '' || !validDays) {
    return null;
  }
  return {
    kind,
    reason,
    days,
    ...(source === '' ? {} : { source }),
    ...(pathPrefix === '' ? {} : { pathPrefix }),
  };
}
