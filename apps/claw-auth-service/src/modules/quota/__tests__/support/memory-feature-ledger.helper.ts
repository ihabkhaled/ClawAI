import type { FeatureUsageRecord } from '../../../../generated/prisma';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

type Where = Record<string, unknown>;

type Condition = {
  in?: unknown[];
  not?: unknown;
  gte?: Date;
  lt?: Date;
  startsWith?: string;
  endsWith?: string;
};

const holds = (value: unknown, wanted: Condition): boolean => {
  const { in: anyOf, not, gte, lt, startsWith, endsWith } = wanted;
  const at = value instanceof Date ? value.getTime() : Number.NaN;
  return (
    (anyOf === undefined || anyOf.includes(value)) &&
    (not === undefined || value !== not) &&
    (gte === undefined || at >= gte.getTime()) &&
    (lt === undefined || at < lt.getTime()) &&
    (startsWith === undefined || String(value).startsWith(startsWith)) &&
    (endsWith === undefined || String(value).endsWith(endsWith))
  );
};

const matches = (row: FeatureUsageRecord, where: Where): boolean =>
  Object.entries(where).every(([field, wanted]) => {
    if (field === 'OR') return (wanted as Where[]).some((option) => matches(row, option));
    if (field === 'AND') return (wanted as Where[]).every((part) => matches(row, part));
    const value: unknown = Reflect.get(row, field);
    return wanted === null || typeof wanted !== 'object'
      ? value === wanted
      : holds(value, wanted as Condition);
  });

/** The `feature_usage_records` table in memory: enough of the client for the real `FeatureUsageRepository`. */
export function createMemoryFeatureLedger(): {
  rows: FeatureUsageRecord[];
  prisma: PrismaService;
  /** The handlers behind `prisma`, for a spec that spies on one of them. */
  client: object;
} {
  const rows: FeatureUsageRecord[] = [];
  const findUnique = async ({ where }: { where: Where }): Promise<FeatureUsageRecord | null> =>
    rows.find((row) => matches(row, where)) ?? null;
  const featureUsageRecord = {
    findUnique,
    upsert: async (input: { where: Where; create: Partial<FeatureUsageRecord> }) =>
      (await findUnique(input)) ?? featureUsageRecord.create({ data: input.create }),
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
  return { rows, prisma: prismaDouble(client), client };
}
