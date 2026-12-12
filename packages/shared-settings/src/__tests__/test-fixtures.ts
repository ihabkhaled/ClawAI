import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '../enums/setting-definition.enum';
import { SettingRelationOperator } from '../enums/setting-relation-operator.enum';
import type { SettingHistoryEntry, SettingHistoryWrite } from '../types/setting-contract.types';
import type {
  SettingsClock,
  SettingsLogSink,
  SettingsMetricLabels,
  SettingsMetricsSink,
  StoredSettingRow,
} from '../types/setting-reader.types';
import type {
  SettingsStore,
  SettingsStoreTransaction,
  SettingUpsertInput,
} from '../types/setting-store.types';
import { defineRegistry } from '../utilities/define-registry.utility';
import { defineSetting } from '../utilities/define-setting.utility';

export const demoRegistry = defineRegistry(
  'demo',
  {
    maxClips: defineSetting({
      key: 'demo.maxClips',
      type: SettingType.Int,
      default: 10,
      min: 1,
      max: 50,
      step: 1,
      unit: 'clips',
      description: 'Most clips one job may produce.',
      group: 'Limits',
      appliesAt: SettingAppliesAt.NextRun,
    }),
    minClipMs: defineSetting({
      key: 'demo.minClipMs',
      type: SettingType.Int,
      default: 5000,
      min: 1000,
      max: 600_000,
      unit: 'ms',
      description: 'Shortest clip.',
      group: 'Limits',
      appliesAt: SettingAppliesAt.NextRun,
    }),
    maxClipMs: defineSetting({
      key: 'demo.maxClipMs',
      type: SettingType.Int,
      default: 60_000,
      min: 1000,
      max: 600_000,
      unit: 'ms',
      description: 'Longest clip.',
      group: 'Limits',
      appliesAt: SettingAppliesAt.NextRun,
    }),
    budget: defineSetting({
      key: 'demo.budget',
      type: SettingType.MicroUsd,
      default: 5_000_000n,
      min: 0n,
      max: 1_000_000_000_000n,
      step: 1000n,
      unit: 'micro-USD',
      description: 'Daily budget.',
      group: 'Money',
      appliesAt: SettingAppliesAt.Live,
      danger: SettingDanger.Dangerous,
      editPermission: 'billing.edit',
    }),
    big: defineSetting({
      key: 'demo.big',
      type: SettingType.Bigint,
      default: 0n,
      min: -9_007_199_254_740_993n,
      max: 9_007_199_254_740_993n,
      unit: 'bytes',
      description: 'A bigint that passes the safe-integer range.',
      group: 'Money',
      appliesAt: SettingAppliesAt.Live,
    }),
    ratio: defineSetting({
      key: 'demo.ratio',
      type: SettingType.Float,
      default: 0.5,
      min: 0,
      max: 1,
      unit: 'ratio',
      description: 'A share.',
      group: 'Tuning',
      appliesAt: SettingAppliesAt.Live,
    }),
    timeout: defineSetting({
      key: 'demo.timeout',
      type: SettingType.DurationS,
      default: 30,
      min: 1,
      max: 3600,
      unit: 'seconds',
      description: 'Timeout.',
      group: 'Tuning',
      appliesAt: SettingAppliesAt.Live,
    }),
    enabled: defineSetting({
      key: 'demo.enabled',
      type: SettingType.Bool,
      default: false,
      unit: '',
      description: 'Kill switch.',
      group: 'Switches',
      appliesAt: SettingAppliesAt.Live,
      danger: SettingDanger.Caution,
      ttlSeconds: 15,
      failMode: SettingFailMode.Refuse,
    }),
    mode: defineSetting({
      key: 'demo.mode',
      type: SettingType.Enum,
      default: 'fast',
      options: ['fast', 'careful'],
      unit: '',
      description: 'Mode.',
      group: 'Tuning',
      appliesAt: SettingAppliesAt.NextRun,
    }),
    model: defineSetting({
      key: 'demo.model',
      type: SettingType.ModelId,
      default: 'gemini-2.5-pro',
      modelRole: 'chat',
      unit: '',
      description: 'Model.',
      group: 'Models',
      appliesAt: SettingAppliesAt.NextRun,
    }),
  },
  {
    relations: [
      {
        left: 'demo.minClipMs',
        operator: SettingRelationOperator.LessOrEqual,
        right: 'demo.maxClipMs',
      },
    ],
  },
);

export function row(key: string, value: string, version = 1): StoredSettingRow {
  return {
    key,
    value,
    version,
    updatedAt: '2026-12-01T00:00:00.000Z',
    updatedBy: 'admin-1',
    defaultHash: null,
  };
}

export type FakeClock = SettingsClock & { advance(seconds: number): void };

export function fakeClock(start = 1_000_000): FakeClock {
  let current = start;
  return {
    now: () => current,
    advance: (seconds: number) => {
      current += seconds * 1000;
    },
  };
}

export type RecordingSinks = {
  logger: SettingsLogSink;
  metrics: SettingsMetricsSink;
  warnings: string[];
  errors: string[];
  counters: { name: string; labels: SettingsMetricLabels | undefined }[];
  gauges: { name: string; value: number }[];
};

export function recordingSinks(): RecordingSinks {
  const sinks: RecordingSinks = {
    warnings: [],
    errors: [],
    counters: [],
    gauges: [],
    logger: {
      warn: (message: string) => {
        sinks.warnings.push(message);
      },
      error: (message: string) => {
        sinks.errors.push(message);
      },
    },
    metrics: {
      increment: (name: string, labels?: SettingsMetricLabels) => {
        sinks.counters.push({ name, labels });
      },
      gauge: (name: string, value: number) => {
        sinks.gauges.push({ name, value });
      },
    },
  };
  return sinks;
}

export type MemoryStore = SettingsStore & {
  rows: Map<string, StoredSettingRow>;
  history_: SettingHistoryWrite[];
  transactions: number;
};

/** An in-memory store with the compare-and-set semantics the interface documents. */
export function memoryStore(initial: StoredSettingRow[] = []): MemoryStore {
  const rows = new Map(initial.map((entry): [string, StoredSettingRow] => [entry.key, entry]));
  const written: SettingHistoryWrite[] = [];
  const tx: SettingsStoreTransaction = {
    find: async (key) => rows.get(key) ?? null,
    list: async () => [...rows.values()],
    upsertWithVersion: async (input: SettingUpsertInput) => {
      const existing = rows.get(input.key);
      if ((existing?.version ?? 0) !== input.expectedVersion) {
        return null;
      }
      const saved: StoredSettingRow = {
        key: input.key,
        value: input.value,
        version: input.expectedVersion + 1,
        updatedAt: new Date('2026-12-02T00:00:00.000Z'),
        updatedBy: input.actor,
        defaultHash: existing?.defaultHash ?? input.defaultHash,
      };
      rows.set(input.key, saved);
      return saved;
    },
    delete: async (key, expectedVersion) => {
      if (rows.get(key)?.version !== expectedVersion) {
        return false;
      }
      rows.delete(key);
      return true;
    },
    appendHistory: async (entry) => {
      written.push(entry);
    },
  };
  const store: MemoryStore = {
    rows,
    history_: written,
    transactions: 0,
    list: async () => [...rows.values()],
    find: async (key) => rows.get(key) ?? null,
    history: async (key, limit): Promise<SettingHistoryEntry[]> =>
      written
        .filter((entry) => entry.key === key)
        .slice(0, limit)
        .map((entry) => ({ ...entry, createdAt: '2026-12-02T00:00:00.000Z' })),
    transaction: async (work) => {
      store.transactions += 1;
      return work(tx);
    },
  };
  return store;
}
