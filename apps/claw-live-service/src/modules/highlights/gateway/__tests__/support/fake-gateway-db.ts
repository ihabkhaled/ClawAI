import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';
import type { FakeHighlightMoneyDb } from '../../../billing/__tests__/helpers/fake-highlight-money-db.helper';

type Row = Record<string, unknown>;

/** What the gateway reads beyond the money tables, over plain arrays. */
export type FakeGatewayRows = {
  tombstones: Row[];
  units: Array<{ jobId: string; stage: string; unitKey: string; input: unknown }>;
  renditions: Array<{ id: string; aspect: string; renderVersion: number; clip: { jobId: string } }>;
  clips: Array<{ id: string; jobId: string; startMs?: number; endMs?: number }>;
};

function matchesFilter(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'NOT') return !matchesFilter(row, expected as Row);
    const actual: unknown = Reflect.get(row, key);
    if (expected === null || typeof expected !== 'object') return actual === expected;
    const condition = expected as { not?: unknown; contains?: string };
    return condition.contains === undefined
      ? actual !== condition.not
      : String(actual).includes(condition.contains);
  });
}

export function fakeGatewayPrisma(
  money: FakeHighlightMoneyDb,
  rows: FakeGatewayRows,
): PrismaService {
  const base = money.handlers() as unknown as Record<string, Record<string, unknown>>;
  const countOf =
    (table: () => Row[]) =>
    async ({ where }: { where: Row }) =>
      table().filter((row) => matchesFilter(row, where)).length;
  return prismaDouble({
    ...base,
    highlightJob: base['highlightJob'],
    highlightUsageCharge: {
      ...base['highlightUsageCharge'],
      count: countOf(() => money.charges.rows),
    },
    highlightSpendReservation: {
      ...base['highlightSpendReservation'],
      count: countOf(() => money.reservations.rows),
    },
    highlightProviderCost: {
      ...base['highlightProviderCost'],
      // The gateway counts a job's model calls; the daily caps use the money table's own count
      // and aggregate.
      count: async (args: { where: { jobId?: string; stage?: { not: string } } }) =>
        args.where.jobId === undefined
          ? (money.providerCosts.api()['count'] as (given: unknown) => Promise<number>)(args)
          : money.providerCosts.rows.filter(
              (row) => row['jobId'] === args.where.jobId && row['stage'] !== args.where.stage?.not,
            ).length,
    },
    highlightTombstone: {
      findUnique: async ({ where }: { where: { jobId: string } }) =>
        rows.tombstones.find((row) => row['jobId'] === where.jobId) ?? null,
    },
    highlightWorkUnit: {
      findUnique: async ({
        where: key,
      }: {
        where: { jobId: string; stage: string; unitKey: string };
      }) => {
        return (
          rows.units.find(
            (unit) =>
              unit.jobId === key.jobId && unit.stage === key.stage && unit.unitKey === key.unitKey,
          ) ?? null
        );
      },
    },
    highlightRendition: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        rows.renditions.find((row) => row.id === where.id) ?? null,
    },
    highlightClip: {
      count: async ({ where }: { where: { id: string; jobId: string } }) =>
        rows.clips.filter((row) => row.id === where.id && row.jobId === where.jobId).length,
      findFirst: async ({ where }: { where: { id: string; jobId: string } }) => {
        const clip = rows.clips.find((row) => row.id === where.id && row.jobId === where.jobId);
        return clip === undefined
          ? null
          : { startMs: clip.startMs ?? 0, endMs: clip.endMs ?? 60_000 };
      },
    },
  });
}
