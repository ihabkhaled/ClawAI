import type {
  SettingErrorBody,
  SettingHistoryEntry,
  SettingHistoryWrite,
  SettingView,
} from './setting-contract.types';
import type { StoredSettingRow } from './setting-reader.types';

export type SettingUpsertInput = {
  key: string;
  /** Canonical text of the new value. */
  value: string;
  /** Version the caller read; 0 when it saw no row. */
  expectedVersion: number;
  actor: string;
  /** Written only when the row is inserted; an update leaves the stored hash alone. */
  defaultHash: string;
};

/** The writes of one change; a service backs this with one Prisma or Mongo transaction. */
export type SettingsStoreTransaction = {
  find(key: string): Promise<StoredSettingRow | null>;
  list(): Promise<StoredSettingRow[]>;
  /**
   * Compare-and-set. With an existing row, writes only when its version equals `expectedVersion`
   * and stores `expectedVersion + 1`. With no row, inserts at version 1 when `expectedVersion` is 0.
   * Returns null when the version did not match.
   */
  upsertWithVersion(input: SettingUpsertInput): Promise<StoredSettingRow | null>;
  /** Deletes the row only when its version equals `expectedVersion`; false when it did not. */
  delete(key: string, expectedVersion: number): Promise<boolean>;
  appendHistory(entry: SettingHistoryWrite): Promise<void>;
};

export type SettingsStore = {
  list(): Promise<StoredSettingRow[]>;
  find(key: string): Promise<StoredSettingRow | null>;
  history(key: string, limit: number): Promise<SettingHistoryEntry[]>;
  /** Runs `work` in one transaction: every write inside commits together or not at all. */
  transaction<T>(work: (tx: SettingsStoreTransaction) => Promise<T>): Promise<T>;
};

export type SettingUpdateInput = {
  key: string;
  value: unknown;
  reason?: string;
  expectedVersion: number;
};

export type SettingResetInput = {
  key: string;
  reason?: string;
  /** When given, the reset is refused if the row has moved on since the caller read it. */
  expectedVersion?: number;
};

export type SettingMutationResult =
  { ok: true; view: SettingView } | { ok: false; status: number; error: SettingErrorBody };

export type SeedRow = {
  key: string;
  /** Canonical text of the registry default. */
  value: string;
  defaultHash: string;
};

export type DefaultChangedDrift = {
  key: string;
  storedValue: string;
  oldHash: string;
  newHash: string;
  newDefault: string;
};

export type SettingsDrift = {
  /** Rows in this scope with no definition. */
  orphans: string[];
  /** Rows that still hold the old default after the registry default moved. */
  defaultChanged: DefaultChangedDrift[];
};
