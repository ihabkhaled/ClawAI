import type {
  TunableSettingsDelegates,
  TunableSettingsPrismaClient,
} from '@claw/shared-settings-nest';

type Row = Awaited<ReturnType<TunableSettingsDelegates['tunableSetting']['findMany']>>[number];
type HistoryRow = Awaited<
  ReturnType<TunableSettingsDelegates['tunableSettingHistory']['findMany']>
>[number];

/**
 * The two settings tables held in memory with the semantics the shared repository relies on (compare-and-set on
 * key and version, `ON CONFLICT DO NOTHING` for the boot insert), so the wiring spec runs the real shared
 * module, controller and this service's own parts end to end with no database. A real PostgreSQL run is a live lane.
 */
export class InMemorySettingsPrisma implements TunableSettingsPrismaClient {
  readonly settings = new Map<string, Row>();
  readonly history: HistoryRow[] = [];
  private tick = 0;

  readonly tunableSetting: TunableSettingsDelegates['tunableSetting'] = {
    findMany: async () => [...this.settings.values()].sort((a, b) => a.key.localeCompare(b.key)),
    findUnique: async ({ where }) => this.settings.get(where.key) ?? null,
    createMany: async ({ data }) => {
      let count = 0;
      for (const item of data) {
        if (!this.settings.has(item.key)) {
          this.settings.set(item.key, { ...item, updatedAt: this.now() });
          count += 1;
        }
      }
      return { count };
    },
    updateMany: async ({ where, data }) => {
      const current = this.settings.get(where.key);
      if (current?.version !== where.version) return { count: 0 };
      this.settings.set(where.key, { ...current, ...data, updatedAt: this.now() });
      return { count: 1 };
    },
    deleteMany: async ({ where }) => {
      const current = this.settings.get(where.key);
      if (current?.version !== where.version) return { count: 0 };
      this.settings.delete(where.key);
      return { count: 1 };
    },
  };

  readonly tunableSettingHistory: TunableSettingsDelegates['tunableSettingHistory'] = {
    findMany: async ({ where, take }) =>
      this.history
        .filter((entry) => entry.key === where.key)
        .reverse()
        .slice(0, take),
    create: async ({ data }) => {
      this.history.push({ ...data, createdAt: this.now() });
    },
    aggregate: async ({ where }) => {
      const versions = this.history
        .filter((entry) => entry.key === where.key)
        .map((e) => e.version);
      return { _max: { version: versions.length === 0 ? null : Math.max(...versions) } };
    },
  };

  async $transaction<T>(work: (client: TunableSettingsDelegates) => Promise<T>): Promise<T> {
    return work(this);
  }

  /** The boot insert: values are `[id, key, value, key, defaultHash]`, in the order the SQL binds them. */
  async $executeRaw(_query: TemplateStringsArray, ...values: unknown[]): Promise<number> {
    const [, key, value, , defaultHash] = values as [string, string, string, string, string];
    if (this.settings.has(key)) return 0;
    this.settings.set(key, {
      key,
      value,
      version: 1,
      updatedAt: this.now(),
      updatedByUserId: null,
      defaultHash,
    });
    return 1;
  }

  private now(): Date {
    this.tick += 1;
    return new Date(Date.UTC(2026, 11, 12, 10, 0, this.tick));
  }
}
