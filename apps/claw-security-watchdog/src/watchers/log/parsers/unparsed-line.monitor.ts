import { storedRequestText } from '../../../outcome/http-evidence';
import { setBounded } from '../../bounded-map';
import type { DetectorFinding } from '../types';

/** One report per file per hour: the first unreadable line at once, later ones as a total. */
const REPORT_EVERY_MS = 60 * 60_000;
const MAX_FILES = 50;
const MAX_SAMPLE = 300;

/**
 * Lines that are expected in the access log without being requests: production's log tap writes the
 * container's stderr into the same file (nginx error lines and the image's start-up messages).
 */
const NOT_A_REQUEST: readonly RegExp[] = [
  /^\s*$/,
  /^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2} \[[a-z]{1,8}\] /,
  /^nginx: \[[a-z]{1,8}\] /,
  /^(?:\/docker-entrypoint\.sh|\d{2}-[a-z0-9-]{1,64}\.(?:sh|envsh)): /,
];

interface FileCount {
  unreported: number;
  reportedAtMs: number;
}

/**
 * Counts access-log lines the parser cannot read and reports them as a monitoring gap: a request
 * on such a line was checked by no detector.
 */
export class UnparsedLineMonitor {
  private readonly files = new Map<string, FileCount>();

  observe(filePath: string, line: string, atMs: number): DetectorFinding | null {
    if (NOT_A_REQUEST.some((pattern) => pattern.test(line))) return null;
    const seen = this.files.get(filePath);
    const count = (seen?.unreported ?? 0) + 1;
    if (seen && atMs - seen.reportedAtMs < REPORT_EVERY_MS) {
      setBounded(this.files, filePath, { ...seen, unreported: count }, MAX_FILES);
      return null;
    }
    setBounded(this.files, filePath, { unreported: 0, reportedAtMs: atMs }, MAX_FILES);
    return {
      severity: 'suspicious',
      kind: 'monitoring-gap',
      source: filePath,
      // No count here: the summary is part of the alert's dedupe key.
      summary: 'Access log lines could not be read, so no detector checked those requests',
      evidence: { unparsedLines: count, sample: storedRequestText(line, MAX_SAMPLE) },
    };
  }
}
