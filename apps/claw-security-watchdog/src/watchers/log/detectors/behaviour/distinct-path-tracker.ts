import { storedPath } from '../../../../outcome/http-evidence';
import { setBounded } from '../../../bounded-map';
import { MAX_PATH_KEY, MAX_SAMPLE_PATHS, MAX_TRACKED_SOURCES } from './behaviour.constants';

interface SourcePaths {
  /** path -> last time it was asked for; oldest first. Never longer than the threshold. */
  paths: Map<string, number>;
  sinceMs: number;
  reportedAtMs: number | null;
}

export interface PathRun {
  distinctPaths: number;
  spanMs: number;
  /** Redacted examples, newest last. */
  samplePaths: string[];
}

export interface PathRunRule {
  threshold: number;
  windowMs: number;
  /** The run must have lasted at least this long. */
  minSpanMs: number;
}

/**
 * Counts the different paths each address asked for inside a window, and returns the run once when it
 * reaches the threshold (and again only a full window later).
 */
export class DistinctPathTracker {
  private readonly bySource = new Map<string, SourcePaths>();

  constructor(private readonly rule: PathRunRule) {}

  get trackedSources(): number {
    return this.bySource.size;
  }

  observe(source: string, path: string, atMs: number): PathRun | null {
    const { threshold, windowMs, minSpanMs } = this.rule;
    const entry = this.bySource.get(source) ?? {
      paths: new Map<string, number>(),
      sinceMs: atMs,
      reportedAtMs: null,
    };
    for (const [known, seenAt] of entry.paths) {
      if (atMs - seenAt >= windowMs) entry.paths.delete(known);
    }
    if (entry.paths.size === 0) entry.sinceMs = atMs;
    entry.sinceMs = Math.max(entry.sinceMs, atMs - windowMs);
    setBounded(entry.paths, path.slice(0, MAX_PATH_KEY), atMs, threshold);
    setBounded(this.bySource, source, entry, MAX_TRACKED_SOURCES);

    const spanMs = atMs - entry.sinceMs;
    if (entry.paths.size < threshold || spanMs < minSpanMs) return null;
    if (entry.reportedAtMs !== null && atMs - entry.reportedAtMs < windowMs) return null;
    entry.reportedAtMs = atMs;
    return {
      distinctPaths: entry.paths.size,
      spanMs,
      samplePaths: [...entry.paths.keys()].slice(-MAX_SAMPLE_PATHS).map(storedPath),
    };
  }
}
