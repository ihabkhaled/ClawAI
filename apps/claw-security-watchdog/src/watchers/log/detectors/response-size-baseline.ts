import { setBounded } from '../../bounded-map';
import { pathnameOf } from '../../request-path';
import type { ParsedNginxAccessLine } from '../types';

const MAX_TRACKED_PATHS = 2_000;
const SAMPLES_PER_PATH = 20;
const MIN_SAMPLES = 5;
const MAX_PATH_KEY = 200;
/** "Larger" means at least this many times the usual size AND this many bytes over it. */
const LARGER_FACTOR = 2;
const LARGER_BY_BYTES = 1_024;

export interface ResponseSizeComparison {
  bytes: number;
  /** null until enough ordinary answers of this path were seen since the watchdog started. */
  usualBytes: number | null;
  samples: number;
  larger: boolean;
  note: string;
}

function keyOf(line: ParsedNginxAccessLine): string {
  return `${line.method} ${pathnameOf(line.path).slice(0, MAX_PATH_KEY)}`;
}

/**
 * The usual response size of a path, learned from answered requests that carried no attack text. A
 * served injection that returns much more than usual may have returned data it should not have.
 */
export class ResponseSizeBaseline {
  private readonly byPath = new Map<string, number[]>();

  get trackedPaths(): number {
    return this.byPath.size;
  }

  learn(line: ParsedNginxAccessLine): void {
    if (line.status !== 200 || line.bytesSent < 0) return;
    const key = keyOf(line);
    const sizes = [...(this.byPath.get(key) ?? []), line.bytesSent].slice(-SAMPLES_PER_PATH);
    setBounded(this.byPath, key, sizes, MAX_TRACKED_PATHS);
  }

  compare(line: ParsedNginxAccessLine): ResponseSizeComparison {
    const sizes = [...(this.byPath.get(keyOf(line)) ?? [])].sort((a, b) => a - b);
    const bytes = line.bytesSent;
    const usual = sizes.length >= MIN_SAMPLES ? sizes.at(Math.floor(sizes.length / 2)) : undefined;
    if (usual === undefined || bytes < 0) {
      return {
        bytes,
        usualBytes: null,
        samples: sizes.length,
        larger: false,
        note: 'No usual size is known for this path yet, so the answer cannot be compared.',
      };
    }
    const larger = bytes >= usual * LARGER_FACTOR && bytes - usual >= LARGER_BY_BYTES;
    return {
      bytes,
      usualBytes: usual,
      samples: sizes.length,
      larger,
      note: larger
        ? `The answer was ${bytes} bytes, far more than the usual ${usual} for this path. It may hold data.`
        : `The answer was ${bytes} bytes; this path usually sends ${usual}.`,
    };
  }
}
