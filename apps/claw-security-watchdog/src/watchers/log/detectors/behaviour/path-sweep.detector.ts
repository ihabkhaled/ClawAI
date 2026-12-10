import { toHttpEvidence } from '../../../../outcome/http-evidence';
import { pathnameOf } from '../../../request-path';
import type { LogWatcherConfig } from '../../config';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../types';
import { SWEEP_IGNORED_PREFIX } from './behaviour.constants';
import { DistinctPathTracker } from './distinct-path-tracker';

type PathSweepConfig = Pick<LogWatcherConfig, 'pathSweepThreshold' | 'pathSweepWindowMs'>;

/** Many different missing paths from one address in a short time: someone is guessing what exists. */
export class PathSweepDetector {
  private readonly tracker: DistinctPathTracker;

  constructor(config: PathSweepConfig) {
    this.tracker = new DistinctPathTracker({
      threshold: config.pathSweepThreshold,
      windowMs: config.pathSweepWindowMs,
      minSpanMs: 0,
    });
  }

  get trackedSources(): number {
    return this.tracker.trackedSources;
  }

  observe(line: ParsedNginxAccessLine, atMs: number): DetectorFinding | null {
    if (line.status !== 404) return null;
    const path = pathnameOf(line.path);
    if (path.startsWith(SWEEP_IGNORED_PREFIX)) return null;
    const run = this.tracker.observe(line.remoteAddr, path, atMs);
    if (!run) return null;
    // nginx stamps whole seconds, so a fast sweep spans zero.
    const seconds = Math.max(1, Math.ceil(run.spanMs / 1_000));
    const evidence = toHttpEvidence(line);
    return {
      severity: 'suspicious',
      kind: 'path-sweep',
      outcome: evidence.outcome,
      source: line.remoteAddr,
      summary: `"${line.remoteAddr}" asked for ${run.distinctPaths} different missing paths within ${seconds} second${seconds === 1 ? '' : 's'}`,
      evidence: { ...evidence, ...run },
    };
  }
}
