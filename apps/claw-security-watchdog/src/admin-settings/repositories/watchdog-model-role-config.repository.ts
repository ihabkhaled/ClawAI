import { getWatchdogModelConfigCollection } from '../../shared/mongo-client.js';
import type { WatchdogModelRoleConfigDocument } from '../types/watchdog-model-role-config-document.type.js';
import type { WatchdogModelRef } from '../types/watchdog-model-ref.type.js';

/** CRUD against `watchdog_model_config`, one document per role, `_id` = role. */

export async function listWatchdogModelRoleConfigs(): Promise<WatchdogModelRoleConfigDocument[]> {
  const collection = await getWatchdogModelConfigCollection<WatchdogModelRoleConfigDocument>();
  return collection.find({}).sort({ role: 1 }).toArray();
}

export async function findWatchdogModelRoleConfigByRole(
  role: string,
): Promise<WatchdogModelRoleConfigDocument | null> {
  const collection = await getWatchdogModelConfigCollection<WatchdogModelRoleConfigDocument>();
  return collection.findOne({ _id: role });
}

export async function upsertWatchdogModelRoleConfig(
  role: string,
  primary: WatchdogModelRef,
  fallbacks: WatchdogModelRef[],
  updatedByUserId: string,
): Promise<WatchdogModelRoleConfigDocument> {
  const collection = await getWatchdogModelConfigCollection<WatchdogModelRoleConfigDocument>();
  const now = new Date();
  const result = await collection.findOneAndUpdate(
    { _id: role },
    {
      $set: { role, primary, fallbacks, updatedByUserId, updatedAt: now },
      $setOnInsert: { _id: role, createdAt: now },
    },
    { upsert: true, returnDocument: 'after' },
  );
  if (result === null) {
    throw new Error(`upsert of watchdog model role config "${role}" returned no document`);
  }
  return result;
}

export async function deleteWatchdogModelRoleConfig(role: string): Promise<boolean> {
  const collection = await getWatchdogModelConfigCollection<WatchdogModelRoleConfigDocument>();
  const result = await collection.deleteOne({ _id: role });
  return result.deletedCount > 0;
}
