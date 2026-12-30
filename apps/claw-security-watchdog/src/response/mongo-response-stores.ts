import type { Collection } from 'mongodb';

import { getDatabase } from '../shared/mongo-client';
import {
  ADMIN_ADDRESSES_COLLECTION,
  ADMIN_PROTECTION_MS,
  BLOCKS_COLLECTION,
  RESPONSE_SETTINGS_COLLECTION,
  RESPONSE_SETTINGS_ID,
} from './response.constants';
import type {
  AdminAddressStore,
  AutoBlockSettings,
  BlockRecord,
  BlockStore,
  ResponseSettingsStore,
  SkipReason,
} from './response.types';

type BlockDocument = BlockRecord & { _id: string };

async function blocks(): Promise<Collection<BlockDocument>> {
  return (await getDatabase()).collection<BlockDocument>(BLOCKS_COLLECTION);
}

function toRecord({ _id, ...record }: BlockDocument): BlockRecord {
  return record;
}

export class MongoBlockStore implements BlockStore {
  async ensureIndexes(): Promise<void> {
    const collection = await blocks();
    // At most one active block per address.
    await collection.createIndex(
      { address: 1 },
      { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active_block' },
    );
    await collection.createIndex({ status: 1, expiresAt: 1 });
    await collection.createIndex({ createdAt: -1 });
    await collection.createIndex({ address: 1, createdAt: -1 });
  }

  async insert(record: BlockRecord): Promise<void> {
    await (await blocks()).insertOne({ ...record, _id: record.id });
  }

  async findActiveByAddress(address: string): Promise<BlockRecord | null> {
    const document = await (await blocks()).findOne({ address, status: 'active' });
    return document === null ? null : toRecord(document);
  }

  async find(id: string): Promise<BlockRecord | null> {
    const document = await (await blocks()).findOne({ _id: id });
    return document === null ? null : toRecord(document);
  }

  async listByAddressSince(address: string, since: Date): Promise<BlockRecord[]> {
    const documents = await (
      await blocks()
    )
      .find({ address, status: { $in: ['active', 'expired'] }, createdAt: { $gte: since } })
      .toArray();
    return documents.map(toRecord);
  }

  async listActive(): Promise<BlockRecord[]> {
    const documents = await (
      await blocks()
    )
      .find({ status: 'active' })
      .sort({ createdAt: -1 })
      .toArray();
    return documents.map(toRecord);
  }

  async list(limit: number): Promise<BlockRecord[]> {
    const documents = await (
      await blocks()
    )
      .find({})
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
    return documents.map(toRecord);
  }

  async countActive(): Promise<number> {
    return (await blocks()).countDocuments({ status: 'active' });
  }

  async countBlockedSince(since: Date): Promise<number> {
    return (await blocks()).countDocuments({
      status: { $ne: 'skipped' },
      createdAt: { $gte: since },
    });
  }

  async wasLiftedSince(address: string, since: Date): Promise<boolean> {
    const found = await (
      await blocks()
    ).countDocuments({ address, status: 'lifted', endedAt: { $gte: since } }, { limit: 1 });
    return found > 0;
  }

  async hasSkipSince(address: string, reason: SkipReason, since: Date): Promise<boolean> {
    const found = await (
      await blocks()
    ).countDocuments(
      { address, status: 'skipped', skipReason: reason, createdAt: { $gte: since } },
      { limit: 1 },
    );
    return found > 0;
  }

  async expireDue(now: Date): Promise<number> {
    const result = await (
      await blocks()
    ).updateMany(
      { status: 'active', expiresAt: { $lte: now } },
      { $set: { status: 'expired', endedAt: now } },
    );
    return result.modifiedCount;
  }

  async lift(id: string, userId: string, now: Date): Promise<BlockRecord | null> {
    const document = await (
      await blocks()
    ).findOneAndUpdate(
      { _id: id, status: { $in: ['active', 'expired'] } },
      { $set: { status: 'lifted', endedAt: now, endedByUserId: userId } },
      { returnDocument: 'after' },
    );
    return document === null ? null : toRecord(document);
  }
}

interface SettingsDocument {
  _id: string;
  enabled: boolean;
  updatedAt: Date;
  updatedByUserId: string;
}

async function settingsCollection(): Promise<Collection<SettingsDocument>> {
  return (await getDatabase()).collection<SettingsDocument>(RESPONSE_SETTINGS_COLLECTION);
}

/** No stored row means ON (owner decision 2026-12-11, ADR-282). */
export class MongoResponseSettingsStore implements ResponseSettingsStore {
  async get(): Promise<AutoBlockSettings> {
    const document = await (await settingsCollection()).findOne({ _id: RESPONSE_SETTINGS_ID });
    if (document === null) return { enabled: true, updatedAt: null, updatedByUserId: null };
    return {
      enabled: document.enabled === true,
      updatedAt: document.updatedAt,
      updatedByUserId: document.updatedByUserId,
    };
  }

  async setEnabled(enabled: boolean, userId: string, now: Date): Promise<AutoBlockSettings> {
    await (
      await settingsCollection()
    ).updateOne(
      { _id: RESPONSE_SETTINGS_ID },
      { $set: { enabled, updatedAt: now, updatedByUserId: userId } },
      { upsert: true },
    );
    return { enabled, updatedAt: now, updatedByUserId: userId };
  }
}

interface AdminAddressDocument {
  _id: string;
  lastSeenAt: Date;
}

async function adminAddresses(): Promise<Collection<AdminAddressDocument>> {
  return (await getDatabase()).collection<AdminAddressDocument>(ADMIN_ADDRESSES_COLLECTION);
}

export class MongoAdminAddressStore implements AdminAddressStore {
  async ensureIndexes(): Promise<void> {
    await (
      await adminAddresses()
    ).createIndex(
      { lastSeenAt: 1 },
      { expireAfterSeconds: Math.ceil(ADMIN_PROTECTION_MS / 1_000) + 86_400 },
    );
  }

  async record(address: string, at: Date): Promise<void> {
    await (
      await adminAddresses()
    ).updateOne({ _id: address }, { $max: { lastSeenAt: at } }, { upsert: true });
  }

  async seenSince(address: string, since: Date): Promise<boolean> {
    const found = await (
      await adminAddresses()
    ).countDocuments({ _id: address, lastSeenAt: { $gte: since } }, { limit: 1 });
    return found > 0;
  }
}
