/**
 * Counts per hour, kept in memory and added to Mongo every few seconds, so a flood costs one row per
 * address and hour instead of one per request.
 */
import { TRAFFIC_ROLLUPS_COLLECTION } from '../signals.constants';
import { getSignalsCollection } from '../signals-collections';

const HOUR_MS = 3_600_000;
/** Distinct rows held between two writes; past it, further addresses are counted together. */
export const MAX_PENDING_ROWS = 5_000;
export const OTHER_ADDRESSES = '(other)';

export type RollupType = 'rate-limit' | 'bot';

export interface RollupKey {
  type: RollupType;
  /** A budget name, or a bot class. */
  group: string;
  /** The layer that refused, or the crawler or tool name. */
  name: string;
  /** '' when the address is not kept (browsers). */
  address: string;
}

export interface RollupRow extends RollupKey {
  id: string;
  hour: Date;
  count: number;
}

export type RollupWriter = (rows: readonly RollupRow[]) => Promise<void>;

function rowId(key: RollupKey, hourMs: number): string {
  return JSON.stringify([hourMs, key.type, key.group, key.name, key.address]);
}

export class TrafficRollup {
  private rows = new Map<string, RollupRow>();

  add(key: RollupKey, atMs: number): void {
    const hourMs = atMs - (atMs % HOUR_MS);
    const full = this.rows.size >= MAX_PENDING_ROWS && !this.rows.has(rowId(key, hourMs));
    const stored = full && key.address !== '' ? { ...key, address: OTHER_ADDRESSES } : key;
    const id = rowId(stored, hourMs);
    const row = this.rows.get(id);
    if (row) row.count += 1;
    else this.rows.set(id, { ...stored, id, hour: new Date(hourMs), count: 1 });
  }

  drain(): RollupRow[] {
    const drained = [...this.rows.values()];
    this.rows = new Map();
    return drained;
  }

  /** Puts rows back after a failed write, within the same cap. */
  restore(rows: readonly RollupRow[]): void {
    for (const row of rows) {
      const current = this.rows.get(row.id);
      if (current) current.count += row.count;
      else if (this.rows.size < MAX_PENDING_ROWS) this.rows.set(row.id, { ...row });
    }
  }

  async flush(write: RollupWriter = writeRollupRows): Promise<void> {
    const rows = this.drain();
    if (rows.length === 0) return;
    try {
      await write(rows);
    } catch (error) {
      this.restore(rows);
      throw error;
    }
  }
}

export async function writeRollupRows(rows: readonly RollupRow[]): Promise<void> {
  const collection = await getSignalsCollection<{ _id: string; count: number }>(
    TRAFFIC_ROLLUPS_COLLECTION,
  );
  await collection.bulkWrite(
    rows.map(({ id, count, ...fields }) => ({
      updateOne: {
        filter: { _id: id },
        update: { $setOnInsert: fields, $inc: { count } },
        upsert: true,
      },
    })),
    { ordered: false },
  );
}

/** The one counter the log watcher fills and the signals watcher writes out. */
export const sharedTrafficRollup = new TrafficRollup();
