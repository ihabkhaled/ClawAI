import { getWatchdogActionsCollection } from '../../shared/mongo-client';

import type { Fail2banActionRecord } from './ban-records';

/** Where fail2ban action rows are written. Injected in tests. */
export type RecordFail2banAction = (record: Fail2banActionRecord) => Promise<void>;

/** Upserts by id: a replayed line never produces a second row. */
export const recordFail2banActionInMongo: RecordFail2banAction = async (record) => {
  const collection = await getWatchdogActionsCollection<Fail2banActionRecord>();
  await collection.updateOne({ id: record.id }, { $setOnInsert: record }, { upsert: true });
};
