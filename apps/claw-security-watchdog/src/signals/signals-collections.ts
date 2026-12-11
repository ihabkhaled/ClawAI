import type { Collection, Document } from 'mongodb';
import { getDatabase, WATCHDOG_EVENTS_COLLECTION } from '../shared/mongo-client';
import {
  OUTBOUND_DESTINATIONS_COLLECTION,
  OUTBOUND_TTL_SECONDS,
  SESSION_CHANGES_COLLECTION,
  SESSION_ORIGINS_COLLECTION,
  SESSION_TTL_SECONDS,
  SIGN_IN_TTL_SECONDS,
  SIGN_INS_COLLECTION,
  TRAFFIC_ROLLUP_TTL_SECONDS,
  TRAFFIC_ROLLUPS_COLLECTION,
} from './signals.constants';

const indexState: { done: Promise<void> | null } = { done: null };

async function createIndexes(): Promise<void> {
  const database = await getDatabase();
  const expire = (name: string, field: string, seconds: number): Promise<string> =>
    database.collection(name).createIndex({ [field]: 1 }, { expireAfterSeconds: seconds });
  await Promise.all([
    expire(TRAFFIC_ROLLUPS_COLLECTION, 'hour', TRAFFIC_ROLLUP_TTL_SECONDS),
    expire(SIGN_INS_COLLECTION, 'at', SIGN_IN_TTL_SECONDS),
    expire(SESSION_CHANGES_COLLECTION, 'at', SESSION_TTL_SECONDS),
    expire(SESSION_ORIGINS_COLLECTION, 'seenAt', SESSION_TTL_SECONDS),
    expire(OUTBOUND_DESTINATIONS_COLLECTION, 'firstSeenAt', OUTBOUND_TTL_SECONDS),
    database
      .collection(WATCHDOG_EVENTS_COLLECTION)
      .createIndex({ 'rawEvidence.kind': 1, detectedAt: -1 }),
  ]);
}

/** One collection of the signals module; indexes are made on the first use. A failure is retried later. */
export async function getSignalsCollection<TDocument extends Document = Document>(
  name: string,
): Promise<Collection<TDocument>> {
  indexState.done ??= createIndexes().catch((error: unknown) => {
    indexState.done = null;
    throw error;
  });
  await indexState.done;
  const database = await getDatabase();
  return database.collection<TDocument>(name);
}
