import {
  ABUSE_KNOWN_SIGNAL_CODES,
  ABUSE_SIGNAL_LABEL_KEYS,
} from '@/constants/admin-abuse-settings.constants';
import type { AbuseSignalCode } from '@/enums/abuse-signal-code.enum';
import { AbuseSuspensionState } from '@/enums/abuse-suspension-state.enum';
import type {
  UserAbuseEvidence,
  UserAbuseSuspension,
  UserAbuseView,
} from '@/types/admin-abuse.types';

function isKnownSignalCode(code: string): code is AbuseSignalCode {
  return ABUSE_KNOWN_SIGNAL_CODES.some((known) => known === code);
}

/** Running, lifted early by an administrator, or served in full. The server's `active` decides the first. */
export function resolveAbuseSuspensionState(
  suspension: Pick<UserAbuseSuspension, 'active' | 'liftedAt'>,
): AbuseSuspensionState {
  if (suspension.active) {
    return AbuseSuspensionState.ACTIVE;
  }
  return suspension.liftedAt === null ? AbuseSuspensionState.SERVED : AbuseSuspensionState.LIFTED;
}

/**
 * The i18n key naming a signal code, or null for a code this client does not know (the row then
 * shows the code itself: an audit trail must not drop what the server recorded).
 */
export function resolveAbuseSignalLabelKey(code: string): string | null {
  return isKnownSignalCode(code) ? ABUSE_SIGNAL_LABEL_KEYS[code] : null;
}

/** The counts a suspension was decided on, known codes first, unusable values left out. */
export function listAbuseEvidence(
  evidence: UserAbuseEvidence | null | undefined,
): Array<{ code: string; count: number }> {
  const rank = (code: string): number => {
    const index = ABUSE_KNOWN_SIGNAL_CODES.findIndex((known) => known === code);
    return index === -1 ? ABUSE_KNOWN_SIGNAL_CODES.length : index;
  };
  return Object.entries(evidence ?? {})
    .filter(([, count]) => typeof count === 'number' && Number.isFinite(count))
    .map(([code, count]) => ({ code, count }))
    .sort((left, right) => rank(left.code) - rank(right.code));
}

/** Nothing to show: no suspension, no stored signal and neither flag. */
export function isAbuseHistoryEmpty(view: UserAbuseView): boolean {
  return (
    view.suspensions.length === 0 &&
    view.signals.length === 0 &&
    view.bannedDeviceSignins === 0 &&
    view.tokenReuseEvents === 0
  );
}
