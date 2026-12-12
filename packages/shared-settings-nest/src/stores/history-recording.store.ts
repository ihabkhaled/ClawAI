import type {
  SettingHistoryEntry,
  SettingHistoryWrite,
  SettingsStore,
  SettingsStoreTransaction,
  StoredSettingRow,
} from '@claw/shared-settings';

/**
 * Wraps a `SettingsStore` and remembers the history row the change wrote inside its own transaction. The
 * audit line and the change metric are built from that row, never from a later read of the history table: a
 * read after the commit can return another admin's change that landed in between (a different version and
 * reason under this admin's name). A request that wrote no history row (a reset of a key with no row, an
 * update to the value already stored, a concurrent reset that got there first) left nothing to audit or count.
 * One instance serves one request.
 */
export class HistoryRecordingStore implements SettingsStore {
  private written: SettingHistoryWrite | null = null;

  constructor(private readonly inner: SettingsStore) {}

  list(): Promise<StoredSettingRow[]> {
    return this.inner.list();
  }

  find(key: string): Promise<StoredSettingRow | null> {
    return this.inner.find(key);
  }

  history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    return this.inner.history(key, limit);
  }

  async transaction<T>(work: (tx: SettingsStoreTransaction) => Promise<T>): Promise<T> {
    this.written = null;
    return this.inner.transaction((tx) =>
      work({
        ...tx,
        appendHistory: async (entry) => {
          await tx.appendHistory(entry);
          this.written = entry;
        },
      }),
    );
  }

  /** The history row this request committed, or null when it wrote none. Read it only after a successful change. */
  recorded(): SettingHistoryWrite | null {
    return this.written;
  }
}
