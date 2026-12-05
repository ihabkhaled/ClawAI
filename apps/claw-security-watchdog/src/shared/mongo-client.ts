import { MongoClient, type Collection, type Db, type Document } from 'mongodb';
import { logger } from './logger.js';
import { WATCHDOG_LOG_CHAIN_COLLECTION } from '../self-protection/hash-chain.js';

/** This service's own database — never shared with another service's Mongo deployment. */
const DEFAULT_DATABASE_NAME = 'claw_security_watchdog';

export const WATCHDOG_EVENTS_COLLECTION = 'watchdog_events';
export const WATCHDOG_FINDINGS_COLLECTION = 'watchdog_findings';
export const WATCHDOG_ACTIONS_COLLECTION = 'watchdog_actions';
// Added for the admin-settings module (src/admin-settings/): the AI-analysis
// pipeline's per-role model config, and the two admin toggles. Additive only
// — the three collections above and their shape are unchanged.
export const WATCHDOG_MODEL_CONFIG_COLLECTION = 'watchdog_model_config';
export const WATCHDOG_SETTINGS_COLLECTION = 'watchdog_settings';

const connectionState: { clientConnectPromise: Promise<MongoClient> | null } = {
  clientConnectPromise: null,
};

function readMongoUri(): string {
  const mongoUri = process.env['WATCHDOG_MONGO_URI'];
  if (mongoUri === undefined || mongoUri.trim() === '') {
    throw new Error('WATCHDOG_MONGO_URI is not set');
  }
  return mongoUri;
}

async function connect(): Promise<MongoClient> {
  const mongoUri = readMongoUri();
  const client = new MongoClient(mongoUri, {
    serverSelectionTimeoutMS: 5_000,
    maxPoolSize: 10,
  });
  await client.connect();
  logger.info('watchdog mongo client connected');
  return client;
}

/**
 * Returns this service's singleton `MongoClient`, connecting on first call. A failed attempt is
 * never cached: the next caller gets a fresh connect attempt instead of a permanently rejected
 * promise, which is what lets a briefly-down Mongo recover without a process restart.
 */
export function getMongoClient(): Promise<MongoClient> {
  connectionState.clientConnectPromise ??= connect().catch((error: unknown) => {
    connectionState.clientConnectPromise = null;
    throw error;
  });
  return connectionState.clientConnectPromise;
}

export async function getDatabase(): Promise<Db> {
  const client = await getMongoClient();
  const databaseName = process.env['WATCHDOG_MONGO_DB'] ?? DEFAULT_DATABASE_NAME;
  return client.db(databaseName);
}

export async function getWatchdogEventsCollection<TDocument extends Document = Document>(): Promise<
  Collection<TDocument>
> {
  const database = await getDatabase();
  return database.collection<TDocument>(WATCHDOG_EVENTS_COLLECTION);
}

export async function getWatchdogFindingsCollection<
  TDocument extends Document = Document,
>(): Promise<Collection<TDocument>> {
  const database = await getDatabase();
  return database.collection<TDocument>(WATCHDOG_FINDINGS_COLLECTION);
}

export async function getWatchdogActionsCollection<
  TDocument extends Document = Document,
>(): Promise<Collection<TDocument>> {
  const database = await getDatabase();
  return database.collection<TDocument>(WATCHDOG_ACTIONS_COLLECTION);
}

export async function getWatchdogModelConfigCollection<
  TDocument extends Document = Document,
>(): Promise<Collection<TDocument>> {
  const database = await getDatabase();
  return database.collection<TDocument>(WATCHDOG_MODEL_CONFIG_COLLECTION);
}

export async function getWatchdogSettingsCollection<
  TDocument extends Document = Document,
>(): Promise<Collection<TDocument>> {
  const database = await getDatabase();
  return database.collection<TDocument>(WATCHDOG_SETTINGS_COLLECTION);
}

// Added for the self-protection module's tamper-evident hash chain
// (src/self-protection/hash-chain.ts): the one collection it reads/writes.
// Re-exports the self-protection module's own constant rather than a second
// copy, so the collection name has exactly one source of truth.
export async function getWatchdogLogChainCollection<
  TDocument extends Document = Document,
>(): Promise<Collection<TDocument>> {
  const database = await getDatabase();
  return database.collection<TDocument>(WATCHDOG_LOG_CHAIN_COLLECTION);
}

/** For graceful shutdown and test teardown. A no-op when nothing ever connected. */
export async function closeMongoConnection(): Promise<void> {
  if (connectionState.clientConnectPromise === null) {
    return;
  }
  const pendingConnectPromise = connectionState.clientConnectPromise;
  connectionState.clientConnectPromise = null;
  const client = await pendingConnectPromise.catch(() => null);
  if (client !== null) {
    await client.close();
  }
}
