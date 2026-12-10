import { isScannerProbe } from '../../../../outcome/classify-outcome';
import { toHttpEvidence } from '../../../../outcome/http-evidence';
import { pathnameOf } from '../../../request-path';
import type { LogWatcherConfig } from '../../config';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../types';
import { DistinctPathTracker } from './distinct-path-tracker';

type SlowScanConfig = Pick<
  LogWatcherConfig,
  'slowScanThreshold' | 'slowScanWindowMs' | 'slowScanMinSpanMs'
>;

/**
 * Known scanner paths asked for a few at a time over hours, slowly enough that the fail2ban scan rule
 * (2 hits in an hour) may never trip. Only scanner paths count, so ordinary broken links never do.
 */
export class SlowScanDetector {
  private readonly tracker: DistinctPathTracker;

  constructor(config: SlowScanConfig) {
    this.tracker = new DistinctPathTracker({
      threshold: config.slowScanThreshold,
      windowMs: config.slowScanWindowMs,
      minSpanMs: config.slowScanMinSpanMs,
    });
  }

  get trackedSources(): number {
    return this.tracker.trackedSources;
  }

  observe(line: ParsedNginxAccessLine, atMs: number): DetectorFinding | null {
    // A served one is not a quiet scan: `probe-succeeded` and `attack-served` report those.
    if (line.status < 300 || !isScannerProbe(line.path)) return null;
    const run = this.tracker.observe(line.remoteAddr, pathnameOf(line.path), atMs);
    if (!run) return null;
    const evidence = toHttpEvidence(line);
    return {
      severity: 'suspicious',
      kind: 'slow-scan',
      outcome: evidence.outcome,
      source: line.remoteAddr,
      summary: `"${line.remoteAddr}" tried ${run.distinctPaths} different scanner paths spread over ${Math.round(run.spanMs / 60_000)} minutes`,
      evidence: { ...evidence, ...run },
    };
  }
}
