import { getWatchdogFindingsCollection } from '../../shared/mongo-client.js';

/** Persists the set of `user@source` logins already seen, so a restart does not re-announce them. */
export interface LoginBaselineStore {
  /** Returns the persisted set, or null when nothing was ever stored (first run: learn silently). */
  load(): Promise<Set<string> | null>;
  add(keys: readonly string[]): Promise<void>;
}

export class InMemoryLoginBaselineStore implements LoginBaselineStore {
  private keys: Set<string> | null = null;

  async load(): Promise<Set<string> | null> {
    return this.keys === null ? null : new Set(this.keys);
  }

  async add(keys: readonly string[]): Promise<void> {
    this.keys ??= new Set();
    for (const key of keys) this.keys.add(key);
  }
}

const WATCHER = 'host';
const KIND = 'ssh-login-baseline';

interface LoginBaselineDocument {
  watcher: typeof WATCHER;
  kind: typeof KIND;
  key: string;
  firstSeenAt: string;
}

/**
 * Mongo-backed store over the shared `watchdog_findings` collection (same pattern as the vuln
 * baseline). A marker document (`key: '*'`) records that the baseline was initialised, so an
 * empty-but-learned baseline is not mistaken for a first run.
 */
export class MongoLoginBaselineStore implements LoginBaselineStore {
  async load(): Promise<Set<string> | null> {
    const collection = await getWatchdogFindingsCollection<LoginBaselineDocument>();
    const documents = await collection.find({ watcher: WATCHER, kind: KIND }).toArray();
    if (documents.length === 0) return null;
    return new Set(documents.map((document) => document.key).filter((key) => key !== '*'));
  }

  async add(keys: readonly string[]): Promise<void> {
    const collection = await getWatchdogFindingsCollection<LoginBaselineDocument>();
    const firstSeenAt = new Date().toISOString();
    const withMarker = ['*', ...keys];
    await Promise.all(
      withMarker.map((key) =>
        collection.updateOne(
          { watcher: WATCHER, kind: KIND, key },
          { $setOnInsert: { watcher: WATCHER, kind: KIND, key, firstSeenAt } },
          { upsert: true },
        ),
      ),
    );
  }
}
