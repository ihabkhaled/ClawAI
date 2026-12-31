import type {
  SettingHistoryEntry,
  SettingsStore,
  SettingsStoreTransaction,
  SettingUpsertInput,
  StoredSettingRow,
} from '@claw/shared-settings';
import { MongoServerError, type Collection } from 'mongodb';

import { getDatabase } from '../shared/mongo-client';
import {
  EVIDENCE_SETTINGS_COLLECTION,
  EVIDENCE_SETTINGS_HISTORY_COLLECTION,
} from './evidence.constants';

type RowDocument = Omit<StoredSettingRow, 'key'> & { _id: string };

const DUPLICATE_KEY = 11_000;

const rows = async (): Promise<Collection<RowDocument>> =>
  (await getDatabase()).collection<RowDocument>(EVIDENCE_SETTINGS_COLLECTION);
const historyRows = async (): Promise<Collection<SettingHistoryEntry>> =>
  (await getDatabase()).collection<SettingHistoryEntry>(EVIDENCE_SETTINGS_HISTORY_COLLECTION);

const toRow = ({ _id, ...rest }: RowDocument): StoredSettingRow => ({ key: _id, ...rest });

async function compareAndSet(input: SettingUpsertInput): Promise<StoredSettingRow | null> {
  const collection = await rows();
  const next = {
    value: input.value,
    version: input.expectedVersion + 1,
    updatedAt: new Date(),
    updatedBy: input.actor,
  };
  if (input.expectedVersion === 0) {
    try {
      await collection.insertOne({ _id: input.key, ...next, defaultHash: input.defaultHash });
    } catch (error) {
      // Another admin wrote it first: a lost race, not a failure.
      if (error instanceof MongoServerError && error.code === DUPLICATE_KEY) return null;
      throw error;
    }
    return { key: input.key, ...next, defaultHash: input.defaultHash };
  }
  const updated = await collection.findOneAndUpdate(
    { _id: input.key, version: input.expectedVersion },
    { $set: next },
    { returnDocument: 'after' },
  );
  return updated === null ? null : toRow(updated);
}

/**
 * The watchdog's settings table. Its Mongo is a single node, so there are no transactions: the
 * version check keeps two writers apart, and the history row is written right after the value.
 */
export class MongoEvidenceSettingsStore implements SettingsStore {
  async list(): Promise<StoredSettingRow[]> {
    return (await (await rows()).find().toArray()).map(toRow);
  }

  async find(key: string): Promise<StoredSettingRow | null> {
    const document = await (await rows()).findOne({ _id: key });
    return document === null ? null : toRow(document);
  }

  async history(key: string, limit: number): Promise<SettingHistoryEntry[]> {
    return (await historyRows())
      .find({ key }, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
  }

  async transaction<T>(work: (tx: SettingsStoreTransaction) => Promise<T>): Promise<T> {
    return work({
      find: (key) => this.find(key),
      list: () => this.list(),
      upsertWithVersion: compareAndSet,
      delete: async (key, expectedVersion) =>
        (await (await rows()).deleteOne({ _id: key, version: expectedVersion })).deletedCount > 0,
      appendHistory: async (entry) => {
        await (await historyRows()).insertOne({ ...entry, createdAt: new Date().toISOString() });
      },
    });
  }
}
