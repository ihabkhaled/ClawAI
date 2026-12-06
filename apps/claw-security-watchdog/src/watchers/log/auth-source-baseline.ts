import { getWatchdogFindingsCollection } from '../../shared/mongo-client.js';

/** Persists the set of ssh `user@source` logins already seen, so a restart does not re-announce them. */
export interface AuthSourceBaselineStore {
  /** The persisted set, or null when nothing was ever stored (first run: learn silently). */
  load(): Promise<Set<string> | null>;
  add(keys: readonly string[]): Promise<void>;
}

export class InMemoryAuthSourceBaselineStore implements AuthSourceBaselineStore {
  private keys: Set<string> | null = null;

  async load(): Promise<Set<string> | null> {
    return this.keys === null ? null : new Set(this.keys);
  }

  async add(keys: readonly string[]): Promise<void> {
    this.keys ??= new Set();
    for (const key of keys) this.keys.add(key);
  }
}

const WATCHER = 'log';
const KIND = 'auth-ssh-source-baseline';

interface AuthSourceBaselineDocument {
  watcher: typeof WATCHER;
  kind: typeof KIND;
  key: string;
  firstSeenAt: string;
}

/**
 * Mongo-backed store over `watchdog_findings`, the same pattern as the host watcher's ssh login baseline
 * (own `kind`, so the two never mix). A marker document (`key: '*'`) records that the baseline was
 * initialised, so an empty-but-learned baseline is not mistaken for a first run.
 */
export class MongoAuthSourceBaselineStore implements AuthSourceBaselineStore {
  async load(): Promise<Set<string> | null> {
    const collection = await getWatchdogFindingsCollection<AuthSourceBaselineDocument>();
    const documents = await collection.find({ watcher: WATCHER, kind: KIND }).toArray();
    if (documents.length === 0) return null;
    return new Set(documents.map((document) => document.key).filter((key) => key !== '*'));
  }

  async add(keys: readonly string[]): Promise<void> {
    const collection = await getWatchdogFindingsCollection<AuthSourceBaselineDocument>();
    const firstSeenAt = new Date().toISOString();
    await Promise.all(
      ['*', ...keys].map((key) =>
        collection.updateOne(
          { watcher: WATCHER, kind: KIND, key },
          { $setOnInsert: { watcher: WATCHER, kind: KIND, key, firstSeenAt } },
          { upsert: true },
        ),
      ),
    );
  }
}
