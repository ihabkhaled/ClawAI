import type { DetectorFinding } from '../types';
import type { LogWatcherConfig } from '../config';

type LogTamperConfig = Pick<LogWatcherConfig, 'tamperGapMs'>;

type TamperSignalKind = 'log-gap' | 'out-of-order-timestamp' | 'log-truncation';

interface TamperSignal {
  kind: TamperSignalKind;
  detail: Record<string, unknown>;
}

interface FileTamperState {
  lastTimeMs: number | null;
  lastSeq: number;
  lastSize: number | null;
  /** Recent signals (wall-clock detection time), used to spot a co-occurring multi-signal tamper event. */
  recentSignals: { kind: TamperSignalKind; detectedAtMs: number }[];
}

/** How a tolerance is applied to out-of-order detection, to absorb clock jitter/log-writer buffering. */
const OUT_OF_ORDER_TOLERANCE_MS = 2_000;

/**
 * Watches one log file's line-by-line timeline for signs it was tampered
 * with: a suspiciously large gap between consecutive lines (lines deleted or
 * logging silently stopped), a timestamp that goes backwards (lines spliced
 * in or reordered), and a file that shrank between reads (truncated in
 * place rather than rotated by rename).
 *
 * A single sign is 'suspicious'. Two or more distinct signs on the same file
 * within the configured gap window are 'confirmed-threat' — an attacker
 * covering tracks tends to truncate AND leave a gap, or splice in
 * out-of-order lines AND leave a gap.
 */
export class LogTamperDetector {
  private readonly stateByFile = new Map<string, FileTamperState>();

  constructor(private readonly config: LogTamperConfig) {}

  observeLine(
    filePath: string,
    seq: number,
    timeMs: number | null,
    now: number = Date.now(),
  ): DetectorFinding | null {
    const state = this.stateFor(filePath);
    const signals: TamperSignal[] = [];

    if (timeMs !== null) {
      if (state.lastTimeMs !== null && timeMs < state.lastTimeMs - OUT_OF_ORDER_TOLERANCE_MS) {
        signals.push({
          kind: 'out-of-order-timestamp',
          detail: { previousTimeMs: state.lastTimeMs, lineTimeMs: timeMs, seq },
        });
      } else if (state.lastTimeMs !== null && timeMs - state.lastTimeMs > this.config.tamperGapMs) {
        signals.push({
          kind: 'log-gap',
          detail: {
            previousTimeMs: state.lastTimeMs,
            lineTimeMs: timeMs,
            gapMs: timeMs - state.lastTimeMs,
          },
        });
      }
      state.lastTimeMs = timeMs;
    }
    state.lastSeq = seq;

    return this.recordSignals(filePath, state, signals, now);
  }

  observeFileSize(
    filePath: string,
    newSize: number,
    now: number = Date.now(),
  ): DetectorFinding | null {
    const state = this.stateFor(filePath);
    const signals: TamperSignal[] = [];

    if (state.lastSize !== null && newSize < state.lastSize) {
      signals.push({ kind: 'log-truncation', detail: { previousSize: state.lastSize, newSize } });
    }
    state.lastSize = newSize;

    return this.recordSignals(filePath, state, signals, now);
  }

  private recordSignals(
    filePath: string,
    state: FileTamperState,
    signals: TamperSignal[],
    now: number,
  ): DetectorFinding | null {
    if (signals.length === 0) return null;

    const windowStart = now - this.config.tamperGapMs;
    state.recentSignals = state.recentSignals.filter((s) => s.detectedAtMs >= windowStart);
    for (const signal of signals) {
      state.recentSignals.push({ kind: signal.kind, detectedAtMs: now });
    }

    const distinctKinds = new Set(state.recentSignals.map((s) => s.kind));

    if (distinctKinds.size >= 2) {
      return {
        severity: 'confirmed-threat',
        kind: 'log-tamper-multi-signal',
        source: filePath,
        summary: `Multiple log-tamper signs on "${filePath}": ${[...distinctKinds].join(', ')}`,
        evidence: {
          signals: signals.map((s) => ({ kind: s.kind, ...s.detail })),
          distinctKinds: [...distinctKinds],
        },
      };
    }

    const [signal] = signals;
    if (!signal) return null;
    return {
      severity: 'suspicious',
      kind: `log-tamper-${signal.kind}`,
      source: filePath,
      summary: `Log-tamper sign on "${filePath}": ${signal.kind}`,
      evidence: signal.detail,
    };
  }

  private stateFor(filePath: string): FileTamperState {
    const existing = this.stateByFile.get(filePath);
    if (existing) return existing;
    const created: FileTamperState = {
      lastTimeMs: null,
      lastSeq: 0,
      lastSize: null,
      recentSignals: [],
    };
    this.stateByFile.set(filePath, created);
    return created;
  }
}
