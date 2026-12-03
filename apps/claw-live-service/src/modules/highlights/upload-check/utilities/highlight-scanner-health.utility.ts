import {
  HIGHLIGHT_CLAMD_VERSION_BUILT,
  HIGHLIGHT_CLAMD_VERSION_DATABASE,
  HIGHLIGHT_CLAMD_VERSION_MONTHS,
  HIGHLIGHT_CLAMD_VERSION_PROGRAM,
  HIGHLIGHT_SCANNER_CLOCK_SKEW_MS,
  HIGHLIGHT_SCANNER_HEARTBEAT_STALE_MS,
  HIGHLIGHT_SCANNER_SIGNATURE_MAX_AGE_MS,
} from '../constants/highlight-upload-check.constants';
import type {
  HighlightScannerHealthOptions,
  HighlightScannerHealthRecord,
  HighlightScannerHealthReport,
  HighlightScannerProbe,
} from '../types/highlight-upload-check.types';

/**
 * clamd's `zVERSION` reply, or null when it is not clamd. The build time is the daily database's, printed in the
 * scanner container's own time zone, which is UTC (the compose service sets none).
 */
export function parseHighlightClamdVersion(
  reply: string,
): Omit<HighlightScannerProbe, 'reachable'> | null {
  const [program, database, built, ...rest] = reply.replace('\0', '').trimEnd().split('/');
  if (!HIGHLIGHT_CLAMD_VERSION_PROGRAM.test(program ?? '') || rest.length > 0) return null;
  // No database loaded: clamd answers its program version only.
  if (database === undefined) return { signatureVersion: null, signatureBuiltAt: null };
  if (
    !HIGHLIGHT_CLAMD_VERSION_DATABASE.test(database) ||
    !HIGHLIGHT_CLAMD_VERSION_BUILT.test(built ?? '')
  ) {
    return null;
  }
  // `<weekday> <month> <day> <hh:mm:ss> <year>`, already shaped by the pattern.
  const [, month, day, time, year] = (built ?? '').split(' ').filter((part) => part !== '');
  const [hour, minute, second] = (time ?? '').split(':').map(Number);
  const monthIndex = HIGHLIGHT_CLAMD_VERSION_MONTHS.indexOf(month ?? '');
  if (monthIndex < 0) return null;
  return {
    signatureVersion: Number(database),
    signatureBuiltAt: new Date(
      Date.UTC(Number(year), monthIndex, Number(day), hour, minute, second),
    ),
  };
}

/** True only for signatures of a known age of at most two days. */
export function areHighlightSignaturesFresh(builtAt: Date | null, nowMs: number): boolean {
  return builtAt !== null && nowMs - builtAt.getTime() <= HIGHLIGHT_SCANNER_SIGNATURE_MAX_AGE_MS;
}

/**
 * The scanner as live-service's `/health` reports it. No row yet is "not measured". A row that says unreachable, or
 * that the worker stopped rewriting, is down in production; development runs the scanner only as an optional compose
 * profile, so there it reads disabled, as does the explicit development skip switch. Stale or unknown signatures are
 * a second row, so the status page shows Degraded while the scanner still answers.
 */
export function highlightScannerHealthReport(
  record: HighlightScannerHealthRecord | null,
  nowMs: number,
  options: HighlightScannerHealthOptions,
): HighlightScannerHealthReport {
  const disabled: HighlightScannerHealthReport = {
    services: { highlightClamav: 'disabled', highlightClamavSignatures: 'disabled' },
  };
  if (options.scanSkipped) return disabled;
  if (record === null) return {};
  // The worker's role writes checked_at, so a time in the future is not trusted to stay fresh.
  const heartbeatAgeMs = nowMs - record.checkedAt.getTime();
  const reachable =
    record.reachable &&
    heartbeatAgeMs <= HIGHLIGHT_SCANNER_HEARTBEAT_STALE_MS &&
    heartbeatAgeMs >= -HIGHLIGHT_SCANNER_CLOCK_SKEW_MS;
  if (!reachable) {
    return options.production
      ? { services: { highlightClamav: 'down', highlightClamavSignatures: 'down' } }
      : disabled;
  }
  const builtAt = record.signatureBuiltAt;
  return {
    services: {
      highlightClamav: 'up',
      highlightClamavSignatures: areHighlightSignaturesFresh(builtAt, nowMs) ? 'up' : 'down',
    },
    ...(builtAt === null
      ? {}
      : {
          scannerSignatureAgeSeconds: Math.max(0, Math.floor((nowMs - builtAt.getTime()) / 1000)),
        }),
  };
}
