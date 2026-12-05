import type { CertExpiryCheck, WatchdogEventSeverity } from './types.js';

/** Warning bands, in days remaining, from the product spec: warn at 30/14/3 days. */
const INFO_THRESHOLD_DAYS = 30;
const SUSPICIOUS_THRESHOLD_DAYS = 14;
const URGENT_THRESHOLD_DAYS = 3;

export interface CertExpiryAssessment {
  domain: string;
  severity: WatchdogEventSeverity;
  daysRemaining: number;
  summary: string;
}

/** Whole days between `from` and `to`; negative when `to` is already in the past. */
export function daysUntil(to: Date, from: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000;
  return Math.floor((to.getTime() - from.getTime()) / msPerDay);
}

/**
 * Maps a certificate's remaining lifetime to a severity. Checked worst-first
 * so the overlapping windows (<=3 implies <=14 implies <=30) never
 * under-report. Returns null when the certificate is outside every warning
 * band, i.e. there is nothing to report.
 */
export function certExpirySeverity(daysRemaining: number): WatchdogEventSeverity | null {
  if (daysRemaining < 0) return 'confirmed-threat';
  if (daysRemaining <= URGENT_THRESHOLD_DAYS) return 'suspicious';
  if (daysRemaining <= SUSPICIOUS_THRESHOLD_DAYS) return 'suspicious';
  if (daysRemaining <= INFO_THRESHOLD_DAYS) return 'info';
  return null;
}

/**
 * Turns one cert-expiry check into a watcher finding, or null when nothing
 * is worth reporting (the handshake succeeded and expiry is comfortably
 * far out). A failed handshake/fetch is always reported as 'suspicious': it
 * means the watcher could not confirm the certificate is healthy.
 */
export function assessCertExpiry(check: CertExpiryCheck): CertExpiryAssessment | null {
  if (check.error !== undefined || check.expiresAt === null) {
    return {
      domain: check.domain,
      severity: 'suspicious',
      daysRemaining: Number.NaN,
      summary: `Could not read the TLS certificate for ${check.domain}: ${
        check.error ?? 'no certificate returned'
      }`,
    };
  }

  const daysRemaining = daysUntil(check.expiresAt, check.checkedAt);
  const severity = certExpirySeverity(daysRemaining);
  if (severity === null) return null;

  const summary =
    daysRemaining < 0
      ? `TLS certificate for ${check.domain} expired ${Math.abs(daysRemaining)} day(s) ago`
      : `TLS certificate for ${check.domain} expires in ${daysRemaining} day(s)`;

  return { domain: check.domain, severity, daysRemaining, summary };
}
