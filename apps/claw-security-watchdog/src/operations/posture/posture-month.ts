import { HttpError } from '../../alerting/http/http-error';
import { getDatabase } from '../../shared/mongo-client';
import { gatherPostureFacts, type PostureReader, type PostureState } from './posture-facts';
import { scorePosture, type PostureDeduction } from './posture-score';

const COLLECTION = 'watchdog_posture_months';
const HISTORY_MONTHS = 12;
const MONTH = /^\d{4}-(?:0[1-9]|1[0-2])$/;

export interface PostureRecord {
  month: string;
  computedAt: string;
  score: number;
  deductions: PostureDeduction[];
}

export interface PostureStore {
  load(month: string): Promise<PostureRecord | null>;
  save(record: PostureRecord): Promise<void>;
  /** Newest first. */
  history(limit: number): Promise<{ month: string; score: number }[]>;
}

export const mongoPostureStore: PostureStore = {
  async load(month) {
    return (await getDatabase())
      .collection<PostureRecord & { _id: string }>(COLLECTION)
      .findOne({ _id: month }, { projection: { _id: 0 } });
  },
  async save(record) {
    await (
      await getDatabase()
    )
      .collection<PostureRecord & { _id: string }>(COLLECTION)
      .replaceOne({ _id: record.month }, record, { upsert: true });
  },
  async history(limit) {
    const rows = await (
      await getDatabase()
    )
      .collection<PostureRecord & { _id: string }>(COLLECTION)
      .find({}, { projection: { _id: 0, month: 1, score: 1 } })
      .sort({ _id: -1 })
      .limit(limit)
      .toArray();
    return rows.map(({ month, score }) => ({ month, score }));
  },
};

export interface PostureDeps {
  reader: PostureReader;
  store: PostureStore;
  state: (now: Date) => Promise<PostureState>;
}

export interface PostureView {
  month: string;
  isCurrent: boolean;
  /** null for a month nothing was recorded in. */
  record: PostureRecord | null;
  history: { month: string; score: number }[];
}

export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** `?month=2026-12`; absent means this month. */
export function parseMonth(value: string | null, now: Date): string {
  if (value === null || value === '') return monthOf(now);
  if (!MONTH.test(value)) throw new HttpError(400, 'INVALID_QUERY', 'month must look like 2026-12');
  return value;
}

/** Scores the running month from what is true now, and keeps it as that month's record. */
export async function recordCurrentMonth(deps: PostureDeps, now: Date): Promise<PostureRecord> {
  const month = monthOf(now);
  const from = new Date(`${month}-01T00:00:00.000Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const facts = await gatherPostureFacts(deps.reader, await deps.state(now), from, to, now);
  const record = { month, computedAt: now.toISOString(), ...scorePosture(facts) };
  await deps.store.save(record);
  return record;
}

/** The running month is scored fresh; an earlier one is what was recorded while it ran. */
export async function readPosture(
  deps: PostureDeps,
  month: string,
  now: Date,
): Promise<PostureView> {
  const isCurrent = month === monthOf(now);
  const record = isCurrent ? await recordCurrentMonth(deps, now) : await deps.store.load(month);
  return { month, isCurrent, record, history: await deps.store.history(HISTORY_MONTHS) };
}
