import { classifyHeartbeatSeverity } from './classify-severity';
import type { HeartbeatHistoryRecord, HeartbeatHistoryWriterPort } from './explorer.types';

export const HISTORY_SAMPLE_INTERVAL_MS = 5 * 60_000;
export const HISTORY_TICK_INTERVAL_MS = 15_000;

export interface SnapshotRow {
  domain: string;
  state: 'active' | 'idle' | 'silenced';
  reason: string | null;
  message: string;
}

/**
 * Turns the registry's snapshots into history rows: one row whenever a domain's state or reason
 * changes (the first sight counts as a change), plus one sample per domain every 5 minutes.
 * `tick` is pure bookkeeping plus one write, so tests drive it with a fake clock.
 */
export class HeartbeatHistoryRecorder {
  private readonly lastKey = new Map<string, string>();
  private lastSampleAt: number | null = null;

  constructor(
    private readonly writer: HeartbeatHistoryWriterPort,
    private readonly readSnapshot: () => readonly SnapshotRow[],
    private readonly sampleIntervalMs: number = HISTORY_SAMPLE_INTERVAL_MS,
  ) {}

  async tick(now: Date): Promise<number> {
    const rows = this.readSnapshot();
    const sampleDue =
      this.lastSampleAt === null || now.getTime() - this.lastSampleAt >= this.sampleIntervalMs;
    const records: HeartbeatHistoryRecord[] = [];
    for (const row of rows) {
      const key = `${row.state}|${row.reason ?? ''}`;
      const changed = this.lastKey.get(row.domain) !== key;
      this.lastKey.set(row.domain, key);
      if (changed || sampleDue) {
        records.push({
          at: now,
          domain: row.domain,
          state: row.state,
          reason: row.reason,
          message: row.message,
          severity: classifyHeartbeatSeverity(row),
          trigger: changed ? 'change' : 'sample',
        });
      }
    }
    if (sampleDue) this.lastSampleAt = now.getTime();
    await this.writer.write(records);
    return records.length;
  }
}

/** Starts the recorder on a timer; returns the stop function. The timer never keeps the process alive. */
export function startHeartbeatHistoryRecorder(
  recorder: HeartbeatHistoryRecorder,
  onError: (error: unknown) => void,
  tickMs: number = HISTORY_TICK_INTERVAL_MS,
): () => void {
  const run = (): void => {
    recorder.tick(new Date()).catch(onError);
  };
  run();
  const timer = setInterval(run, tickMs);
  timer.unref();
  return () => clearInterval(timer);
}
