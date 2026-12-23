import type { FeatureUsageRecord } from '../../../../generated/prisma';

type Where = Record<string, unknown>;

const matches = (row: FeatureUsageRecord, where: Where): boolean =>
  Object.entries(where).every(([field, wanted]) => {
    if (wanted === undefined) return true;
    if (field === 'OR') return (wanted as Where[]).some((option) => matches(row, option));
    const value: unknown = Reflect.get(row, field);
    if (wanted === null || typeof wanted !== 'object') return value === wanted;
    const { in: anyOf, gte, lt } = wanted as { in?: unknown[]; gte?: Date; lt?: Date };
    const at = value instanceof Date ? value.getTime() : Number.NaN;
    return (
      (anyOf === undefined || anyOf.includes(value)) &&
      (gte === undefined || at >= gte.getTime()) &&
      (lt === undefined || at < lt.getTime())
    );
  });

/** The `feature_usage_records` table in memory: enough of the client for the real `FeatureUsageRepository`. */
export function createMemoryFeatureLedger(): { rows: FeatureUsageRecord[]; prisma: never } {
  const rows: FeatureUsageRecord[] = [];
  const findUnique = async ({
    where,
  }: {
    where: { userId_feature_requestId: Where };
  }): Promise<FeatureUsageRecord | null> =>
    rows.find((row) => matches(row, where.userId_feature_requestId)) ?? null;
  const featureUsageRecord = {
    findUnique,
    upsert: async (input: {
      where: { userId_feature_requestId: Where };
      create: Partial<FeatureUsageRecord>;
    }) => (await findUnique(input)) ?? featureUsageRecord.create({ data: input.create }),
    count: async ({ where }: { where: Where }) => rows.filter((row) => matches(row, where)).length,
    create: async ({
      data,
    }: {
      data: Partial<FeatureUsageRecord>;
    }): Promise<FeatureUsageRecord> => {
      const row = {
        id: `hold-${String(rows.length + 1)}`,
        reservedAt: new Date(),
        consumedAt: null,
        releasedAt: null,
        releaseReason: null,
        leaseOwner: null,
        leaseExpiresAt: null,
        ...data,
      } as FeatureUsageRecord;
      rows.push(row);
      return { ...row };
    },
    update: async ({ where, data }: { where: Where; data: Partial<FeatureUsageRecord> }) =>
      Object.assign(rows.find((row) => matches(row, where)) as FeatureUsageRecord, data),
    updateMany: async ({ where, data }: { where: Where; data: Partial<FeatureUsageRecord> }) => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) Object.assign(row, data);
      return { count: found.length };
    },
  };
  const client = {
    featureUsageRecord,
    $executeRaw: async () => 1,
    $transaction: async <T>(run: (tx: unknown) => Promise<T>): Promise<T> => run(client),
  };
  return { rows, prisma: client as never };
}
