/* eslint-disable security/detect-object-injection -- keys are constants or validated integers, never raw user input */
import { randomUUID } from 'node:crypto';
import type { Collection, Document } from 'mongodb';
import {
  getDatabase,
  getWatchdogActionsCollection,
  getWatchdogEventsCollection,
} from '../shared/mongo-client';
import { logger } from '../shared/logger';
import { loadRetentionConfig } from '../retention/config';
import {
  buildEventsPipeline,
  buildTextSearchPhrase,
  textPhaseTerm,
  TEXT_MATCH_LIMIT,
} from './events-query';
import { buildHistoryPipeline } from './history-query';
import { assembleInsights, buildInsightsPipeline, type InsightsRaw } from './insights';
import type {
  EventsQuery,
  EventsResult,
  ExplorerEventItem,
  ExplorerReaderPort,
  FacetCount,
  HeartbeatHistoryItem,
  HeartbeatHistoryRecord,
  HeartbeatHistoryWriterPort,
  HistoryQuery,
  HistoryResult,
  InsightsResult,
  InsightsWindow,
} from './explorer.types';

export const HEARTBEAT_HISTORY_COLLECTION = 'watchdog_heartbeat_history';
export const EVENTS_TEXT_INDEX_NAME = 'watchdog_events_text';
export const HISTORY_TTL_INDEX_NAME = 'watchdog_heartbeat_history_ttl';
const INDEX_CONFLICT_CODES = [85, 86];
const SECONDS_PER_DAY = 86_400;

export interface HistoryDocument extends HeartbeatHistoryRecord {
  _id: string;
}

export interface FacetPage<TItem> {
  items: TItem[];
  total: { n: number }[];
  [facet: string]: unknown;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function errorCode(error: unknown): number | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = (error as { code: unknown }).code;
    return typeof code === 'number' ? code : null;
  }
  return null;
}

export function facetList(page: FacetPage<unknown>, name: string): FacetCount[] {
  const raw = page[name];
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry: unknown) => {
    const row = entry as { value?: unknown; count?: unknown };
    return typeof row.count === 'number'
      ? [
          {
            value: row.value === null || row.value === undefined ? '' : String(row.value),
            count: row.count,
          },
        ]
      : [];
  });
}

function totalPages(total: number, pageSize: number): number {
  return Math.ceil(total / pageSize);
}

export async function getHistoryCollection(): Promise<Collection<HistoryDocument>> {
  const database = await getDatabase();
  return database.collection<HistoryDocument>(HEARTBEAT_HISTORY_COLLECTION);
}

/** Creates every explorer index once per process (idempotent; the existing `ensureIndexes` pattern). */
const indexState: { promise: Promise<void> | null } = { promise: null };

export function ensureExplorerIndexes(): Promise<void> {
  indexState.promise ??= createIndexes().catch((error: unknown) => {
    indexState.promise = null;
    throw error;
  });
  return indexState.promise;
}

async function createIndexes(): Promise<void> {
  const events = await getWatchdogEventsCollection();
  await events.createIndex({ detectedAt: -1 });
  await events.createIndex({ domain: 1, detectedAt: -1 });
  await events.createIndex({ source: 1, detectedAt: -1 });
  await events.createIndex({ 'rawEvidence.kind': 1, detectedAt: -1 });
  await events.createIndex({ id: 1 });
  await events.createIndex(
    { summary: 'text', source: 'text', 'rawEvidence.kind': 'text' },
    { name: EVENTS_TEXT_INDEX_NAME, default_language: 'none' },
  );
  const actions = await getWatchdogActionsCollection();
  await actions.createIndex({ decidedAt: -1 });
  const history = await getHistoryCollection();
  const ttlSeconds = loadRetentionConfig().retentionDays * SECONDS_PER_DAY;
  try {
    await history.createIndex(
      { at: 1 },
      { name: HISTORY_TTL_INDEX_NAME, expireAfterSeconds: ttlSeconds },
    );
  } catch (error) {
    if (!INDEX_CONFLICT_CODES.includes(errorCode(error) ?? 0)) throw error;
    // The retention setting changed: move the existing TTL index to the new value in place.
    const database = await getDatabase();
    await database.command({
      collMod: HEARTBEAT_HISTORY_COLLECTION,
      index: { name: HISTORY_TTL_INDEX_NAME, expireAfterSeconds: ttlSeconds },
    });
  }
  await history.createIndex({ domain: 1, at: -1 });
  await history.createIndex({ state: 1, at: -1 });
  await history.createIndex({ severity: 1, at: -1 });
  logger.debug('watchdog explorer indexes ensured');
}

/** The text-index phase for a single free-text term; on failure the substring match still answers. */
export async function findTextMatchedIds(
  events: Collection<Document>,
  q: string | null,
): Promise<string[]> {
  const text = textPhaseTerm(q);
  if (text === null) return [];
  try {
    const rows = await events
      .find({ $text: { $search: buildTextSearchPhrase(text) } }, { projection: { _id: 0, id: 1 } })
      .limit(TEXT_MATCH_LIMIT)
      .maxTimeMS(5_000)
      .toArray();
    return rows.flatMap((row) => (typeof row['id'] === 'string' ? [row['id']] : []));
  } catch (error) {
    // The substring fallback still answers; the text index only adds word-level matches.
    logger.warn({ error: describeError(error) }, 'watchdog explorer: text phase failed');
    return [];
  }
}

export function toHistoryItem(
  row: Pick<HistoryDocument, '_id' | 'at' | 'domain' | 'state' | 'reason' | 'message' | 'severity'>,
): HeartbeatHistoryItem {
  return {
    id: row._id,
    at: new Date(row.at).toISOString(),
    domain: row.domain,
    state: row.state,
    reason: row.reason,
    message: row.message,
    severity: row.severity,
  };
}

/** Read side of the explorer: "Mongo-powered search" (text index + escaped substring fallback + aggregation). */
export class MongoExplorerReader implements ExplorerReaderPort {
  async searchEvents(query: EventsQuery): Promise<EventsResult> {
    await ensureExplorerIndexes();
    const events = await getWatchdogEventsCollection();
    const textIds = await findTextMatchedIds(events, query.q);
    const [page] = await events
      .aggregate<FacetPage<ExplorerEventItem>>(buildEventsPipeline(query, textIds), {
        maxTimeMS: 15_000,
        allowDiskUse: false,
      })
      .toArray();
    const total = page?.total[0]?.n ?? 0;
    return {
      items: page?.items ?? [],
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: totalPages(total, query.pageSize),
      facets: {
        severity: page ? facetList(page, 'severity') : [],
        domain: page ? facetList(page, 'domain') : [],
        source: page ? facetList(page, 'source') : [],
        kind: page ? facetList(page, 'kind') : [],
        verdict: page ? facetList(page, 'verdict') : [],
        outcome: page ? facetList(page, 'outcome') : [],
      },
    };
  }

  async searchHistory(query: HistoryQuery): Promise<HistoryResult> {
    await ensureExplorerIndexes();
    const history = await getHistoryCollection();
    const [page] = await history
      .aggregate<
        FacetPage<
          Pick<
            HistoryDocument,
            '_id' | 'at' | 'domain' | 'state' | 'reason' | 'message' | 'severity'
          >
        >
      >(buildHistoryPipeline(query), { maxTimeMS: 15_000 })
      .toArray();
    const total = page?.total[0]?.n ?? 0;
    const items = (page?.items ?? []).map(toHistoryItem);
    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: totalPages(total, query.pageSize),
      facets: {
        domain: page ? facetList(page, 'domain') : [],
        state: page ? facetList(page, 'state') : [],
        severity: page ? facetList(page, 'severity') : [],
      },
    };
  }

  async insights(window: InsightsWindow, now: Date): Promise<InsightsResult> {
    await ensureExplorerIndexes();
    const events = await getWatchdogEventsCollection();
    const [raw] = await events
      .aggregate<InsightsRaw>(buildInsightsPipeline(window, now), { maxTimeMS: 20_000 })
      .toArray();
    return assembleInsights(window, now, {
      buckets: raw?.buckets ?? [],
      topSources: raw?.topSources ?? [],
      topKinds: raw?.topKinds ?? [],
      topDomains: raw?.topDomains ?? [],
    });
  }
}

/** Write side: appends heartbeat history rows. A failure is logged and never thrown to the caller. */
export class MongoHeartbeatHistoryWriter implements HeartbeatHistoryWriterPort {
  async write(records: readonly HeartbeatHistoryRecord[]): Promise<void> {
    if (records.length === 0) return;
    try {
      await ensureExplorerIndexes();
      const history = await getHistoryCollection();
      await history.insertMany(records.map((record) => ({ ...record, _id: randomUUID() })));
    } catch (error) {
      logger.warn({ error: describeError(error) }, 'watchdog heartbeat history write failed');
    }
  }
}
