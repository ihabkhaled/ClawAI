/* eslint-disable security/detect-object-injection -- keys are constants or validated integers, never raw user input */
import { NO_CONTENT_OUTCOMES } from '../outcome/attack-outcome.constants';
import {
  CRITICAL_THREAT_KINDS,
  DISK_HIGH_PERCENT,
  DISK_KINDS,
  DISK_MEDIUM_PERCENT,
  FAIL2BAN_BAN_KIND,
  FAIL2BAN_KINDS,
  FAIL2BAN_MEDIUM_FAILURES,
  FAIL2BAN_RECIDIVE_FRAGMENT,
  HOST_KIND_PREFIX,
  HOST_LEVELS,
  HIGH_KINDS,
  LOW_SUSPICIOUS_KINDS,
  MEDIUM_GAP_KINDS,
  OUTCOME_GRADED_KINDS,
  QUIET_IDLE_REASONS,
  TAMPER_SOURCE,
  type SeverityClass,
} from './severity.constants';

/** The stored fields the classification reads. */
export interface ClassifiableEvent {
  source: string;
  /** Stored severity: info | suspicious | confirmed-threat. */
  severity: string;
  rawEvidence?: Record<string, unknown> | null;
}

function readString(evidence: Record<string, unknown> | null | undefined, key: string): string {
  const value = evidence?.[key];
  return typeof value === 'string' ? value : '';
}

function readNumber(
  evidence: Record<string, unknown> | null | undefined,
  key: string,
): number | null {
  const value = evidence?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The one pure severity rule. First match wins, top to bottom:
 * critical: tamper source; confirmed-threat with an attack-signature/auth-compromise kind.
 * high: confirmed-threat; high kinds (cert expired/missing, OOM, crash loop); disk >= 95 %.
 * medium: suspicious (unless a single weak line, or an attack that got no content back); log input lost;
 * disk >= 85 %; recidive ban.
 * low: everything else (info, fail2ban ban/unban, weak single lines, refused attacks, quiet gaps).
 */
export function classifyEventSeverity(event: ClassifiableEvent): SeverityClass {
  const evidence = event.rawEvidence;
  const kind = readString(evidence, 'kind');
  const confirmed = event.severity === 'confirmed-threat';
  const suspicious = event.severity === 'suspicious';

  if (event.source === TAMPER_SOURCE) return 'critical';
  if (confirmed && CRITICAL_THREAT_KINDS.includes(kind)) return 'critical';
  if (confirmed || HIGH_KINDS.includes(kind)) return 'high';
  if (DISK_KINDS.includes(kind)) {
    const used = readNumber(evidence, 'usedPercent');
    if (used !== null && used >= DISK_HIGH_PERCENT) return 'high';
    if (used !== null && used >= DISK_MEDIUM_PERCENT) return 'medium';
    return 'low';
  }
  if (FAIL2BAN_KINDS.includes(kind)) {
    const isBan = kind === FAIL2BAN_BAN_KIND;
    const recidive =
      isBan && readString(evidence, 'jail').toLowerCase().includes(FAIL2BAN_RECIDIVE_FRAGMENT);
    const failures = readNumber(evidence, 'failures');
    const heavy = isBan && failures !== null && failures >= FAIL2BAN_MEDIUM_FAILURES;
    return recidive || heavy ? 'medium' : 'low';
  }
  const hostLevel = readString(evidence, 'level');
  if (kind.startsWith(HOST_KIND_PREFIX) && HOST_LEVELS.includes(hostLevel)) {
    return hostLevel as SeverityClass;
  }
  if (MEDIUM_GAP_KINDS.includes(kind)) return 'medium';
  const outcome = readString(evidence, 'outcome');
  const gotNothing = NO_CONTENT_OUTCOMES.some((value) => value === outcome);
  if (suspicious && gotNothing && OUTCOME_GRADED_KINDS.includes(kind)) return 'low';
  if (suspicious && !LOW_SUSPICIOUS_KINDS.includes(kind)) return 'medium';
  return 'low';
}

/** The same rule for a watcher row: silenced is a tamper-grade signal, a real gap is medium. */
export function classifyHeartbeatSeverity(row: {
  state: 'active' | 'idle' | 'silenced';
  reason: string | null;
}): SeverityClass {
  if (row.state === 'silenced') return 'critical';
  if (row.state === 'idle') {
    return row.reason !== null && !QUIET_IDLE_REASONS.includes(row.reason) ? 'medium' : 'low';
  }
  return 'low';
}
