import type { SettingSource } from '../enums/setting-state.enum';
import type { SettingsRegistry, SettingValue } from './setting-definition.types';

/** One row of the settings table. `value` is the canonical text; `version` starts at 1. */
export type StoredSettingRow = {
  key: string;
  value: string;
  version: number;
  updatedAt: Date | string;
  updatedBy: string | null;
  /** Hash of the registry default this row was seeded with; null on rows that predate it. */
  defaultHash: string | null;
};

export type SettingsClock = {
  /** Epoch milliseconds. */
  now(): number;
};

export type SettingsLogSink = {
  warn(message: string): void;
  error(message: string): void;
};

export type SettingsMetricLabels = Readonly<Record<string, string>>;

export type SettingsMetricsSink = {
  increment(name: string, labels?: SettingsMetricLabels): void;
  gauge(name: string, value: number): void;
};

export type CachedSettingsReaderOptions = {
  /** Reads the whole table in one query. Called by at most one caller at a time. */
  load: () => Promise<StoredSettingRow[]>;
  registries: readonly SettingsRegistry[];
  clock: SettingsClock;
  logger: SettingsLogSink;
  metrics: SettingsMetricsSink;
  /** Source of jitter, in [0, 1). Defaults to Math.random. */
  random?: () => number;
  /** Cache lifetime for a key without its own `ttlSeconds`. Default 60. */
  defaultTtlSeconds?: number;
  /** Wait after a failed load before trying again. Default 5. */
  retrySeconds?: number;
};

/** What a health endpoint reports: which table state this process is serving. */
export type SettingsLoadedVersion = {
  /** Epoch ms of the last successful load; null before the first. */
  loadedAt: number | null;
  rowCount: number;
  maxVersion: number;
  /** Same on every replica that has read the same rows. */
  fingerprint: string;
  /** Seconds since the last successful load while loads are failing; 0 when healthy. */
  staleSeconds: number;
  invalidKeys: readonly string[];
};

export type SettingInspection = {
  value: SettingValue;
  source: SettingSource;
  version: number;
};
