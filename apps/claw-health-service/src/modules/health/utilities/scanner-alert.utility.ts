import { ServiceStatus } from '@claw/shared-types';

import {
  SCANNER_ALERT_DOWN_AFTER_MS,
  SCANNER_ALERT_EMPTY_TRACK,
  SCANNER_ALERT_MAX_GAP_MS,
  SCANNER_ALERT_MIN_DOWN_PERCENT,
  SCANNER_ALERT_PHASE_SEPARATOR,
  SCANNER_ALERT_RECOVERED_AFTER_MS,
  SCANNER_ALERT_UNKNOWN_SINCE,
} from '../constants/scanner-alert.constants';
import { ScannerNotice } from '../enums/scanner-notice.enum';
import { type ServiceHealthResult } from '../types/health.types';
import {
  type AlertMail,
  type ScannerAlertTarget,
  type ScannerTrack,
} from '../types/scanner-alert.types';

/**
 * Whether the target is up, or null when this snapshot did not measure it (no
 * row, or the row it depends on is not up). Null is never an outage.
 */
export function readScannerRow(
  target: ScannerAlertTarget,
  services: readonly ServiceHealthResult[],
): boolean | null {
  const statusOf = (name: string): ServiceStatus | undefined =>
    services.find((service) => service.name === name)?.status;
  if (target.onlyWhileUp !== null && statusOf(target.onlyWhileUp) !== ServiceStatus.UP) {
    return null;
  }
  const status = statusOf(target.row);
  return status === undefined ? null : status === ServiceStatus.UP;
}

/** Adds one measured reading. A pending outage ends only after a sustained recovery. */
export function trackScannerReading(
  track: ScannerTrack,
  isUp: boolean,
  nowMs: number,
): ScannerTrack {
  const stale =
    track.lastReadingMs !== null && nowMs - track.lastReadingMs > SCANNER_ALERT_MAX_GAP_MS;
  const base = stale ? SCANNER_ALERT_EMPTY_TRACK : track;
  if (!isUp) {
    return {
      downSinceMs: base.downSinceMs ?? nowMs,
      upSinceMs: null,
      lastReadingMs: nowMs,
      readings: base.readings + 1,
      downReadings: base.downReadings + 1,
    };
  }
  const upSinceMs = base.upSinceMs ?? nowMs;
  const recovered = nowMs - upSinceMs >= SCANNER_ALERT_RECOVERED_AFTER_MS;
  const forget = recovered || base.downSinceMs === null;
  const kept = forget ? SCANNER_ALERT_EMPTY_TRACK : { ...base, readings: base.readings + 1 };
  return { ...kept, upSinceMs, lastReadingMs: nowMs };
}

/** The notice the observation has earned, whether or not it was already delivered. */
export function dueScannerNotice(
  track: ScannerTrack,
  isUp: boolean,
  nowMs: number,
): ScannerNotice | null {
  const sinceMs = isUp ? track.upSinceMs : track.downSinceMs;
  const wait = isUp ? SCANNER_ALERT_RECOVERED_AFTER_MS : SCANNER_ALERT_DOWN_AFTER_MS;
  const mostlyDown = track.downReadings * 100 >= track.readings * SCANNER_ALERT_MIN_DOWN_PERCENT;
  if (sinceMs === null || nowMs - sinceMs < wait || (!isUp && !mostlyDown)) {
    return null;
  }
  return isUp ? ScannerNotice.RECOVERED : ScannerNotice.DOWN;
}

/**
 * The start time held in a stored `<phase>|<ISO start>` record, null when there
 * is no record. The value is re-formatted from a parsed date, so a tampered
 * record cannot put text of its own into a mail.
 */
export function readStoredSince(held: string | null): string | null {
  if (held === null) {
    return null;
  }
  const sinceMs = Date.parse(held.split(SCANNER_ALERT_PHASE_SEPARATOR)[1] ?? '');
  return Number.isNaN(sinceMs) ? SCANNER_ALERT_UNKNOWN_SINCE : new Date(sinceMs).toISOString();
}

/**
 * The operator mail. Fixed copy and timestamps only: no host, address, error
 * text or user data. Not localised, like the deployment notice: it goes to the
 * operator mailbox, which has no language preference.
 */
export function buildScannerMail(
  target: ScannerAlertTarget,
  notice: ScannerNotice,
  sinceIso: string,
  untilMs: number,
  siteUrl: string | undefined,
): AlertMail {
  const down = notice === ScannerNotice.DOWN;
  const sinceMs = Date.parse(sinceIso);
  const minutes = Number.isNaN(sinceMs)
    ? null
    : Math.max(0, Math.round((untilMs - sinceMs) / 60_000));
  const lines = [
    down ? `${target.label} is down.` : `${target.label} has recovered.`,
    '',
    `Since: ${sinceIso}`,
    `${down ? 'Down for' : 'Outage lasted about'}: ${minutes === null ? 'unknown' : `${String(minutes)} minutes`}`,
    ...(down ? [`Effect: ${target.effect}`, `Runbook: ${target.runbook}`] : []),
    `Site: ${siteUrl ?? 'not configured'} (Admin, Observability, Service status)`,
    '',
    down
      ? 'One message per incident. Another follows when it recovers.'
      : 'This incident is closed.',
  ];
  return {
    subject: `ClawAI ${down ? 'ALERT' : 'recovered'}: ${target.label}`,
    text: lines.join('\n'),
  };
}
