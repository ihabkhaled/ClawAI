import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

// The Prisma calls of the Live billing repositories, over plain arrays. A transaction rolls back on
// a throw, and the unique ledger and charge keys raise P2002, as Postgres does.

type Row = Record<string, unknown>;

class UniqueViolation extends Error {
  readonly code = 'P2002';
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, expected]) => {
    const actual: unknown = Reflect.get(row, key);
    if (expected instanceof Date) {
      return actual instanceof Date && actual.getTime() === expected.getTime();
    }
    if (expected === null || typeof expected !== 'object') return actual === expected;
    return matchesCondition(actual, expected as { lte?: Date | number; not?: unknown });
  });
}

function matchesCondition(
  actual: unknown,
  condition: { lte?: Date | number; not?: unknown },
): boolean {
  return 'not' in condition
    ? actual !== condition.not
    : condition.lte !== undefined && (actual as Date | number) <= condition.lte;
}

function apply(row: Row, data: Row): void {
  for (const [key, value] of Object.entries(data)) {
    const change = value as { increment?: number | bigint; decrement?: number } | null;
    if (change !== null && typeof change === 'object' && change.increment !== undefined) {
      Reflect.set(row, key, (Reflect.get(row, key) as number) + (change.increment as number));
    } else if (change !== null && typeof change === 'object' && change.decrement !== undefined) {
      Reflect.set(row, key, (Reflect.get(row, key) as number) - change.decrement);
    } else {
      Reflect.set(row, key, value);
    }
  }
}

export class FakeLiveMoneyDb {
  sessions: Row[] = [];
  charges: Row[] = [];
  owed: Row[] = [];
  months: Row[] = [];

  addSession(overrides: Row = {}): Row {
    const row: Row = {
      id: 'sess1',
      userId: 'user1',
      runId: 'run1',
      state: 'ACTIVE',
      paidApprovedAt: new Date(),
      spendingCapMicroUsd: null,
      spentMicroUsd: 0n,
      nextBlockIndex: 0,
      pendingSeconds: 60,
      billedSeconds: 0,
      ...overrides,
    };
    this.sessions.push(row);
    return row;
  }

  asPrisma(): PrismaService {
    const client = this.client();
    return {
      ...client,
      $transaction: async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
        const before = [this.sessions, this.charges, this.owed, this.months].map((rows) =>
          rows.map((row) => ({ ...row })),
        );
        try {
          return await work(client);
        } catch (error: unknown) {
          [this.sessions, this.charges, this.owed, this.months] = before as [
            Row[],
            Row[],
            Row[],
            Row[],
          ];
          throw error;
        }
      },
    } as unknown as PrismaService;
  }

  private client(): Row {
    const find = (rows: Row[], where: Row): Row | null => {
      const found = rows.find((row) => matches(row, where));
      return found === undefined ? null : { ...found };
    };
    const update = (rows: Row[], where: Row, data: Row): { count: number } => {
      const found = rows.filter((row) => matches(row, where));
      for (const row of found) apply(row, data);
      return { count: found.length };
    };
    const monthOf = (userId: string, month: string): Row | undefined =>
      this.months.find((row) => row['userId'] === userId && row['month'] === month);
    return {
      liveViewerSession: {
        updateMany: async ({ where, data }: { where: Row; data: Row }) =>
          update(this.sessions, where, data),
      },
      liveUsageCharge: {
        findUnique: async ({ where }: { where: Row }) => find(this.charges, where),
        create: async ({ data }: { data: Row }) => {
          if (this.charges.some((row) => row['idempotencyKey'] === data['idempotencyKey'])) {
            throw new UniqueViolation('idempotencyKey');
          }
          this.charges.push({ ...data });
          return data;
        },
      },
      liveOwedCharge: {
        create: async ({ data }: { data: Row }) => {
          if (this.owed.some((row) => row['chargeKey'] === data['chargeKey'])) {
            throw new UniqueViolation('chargeKey');
          }
          const row: Row = {
            attempts: 0,
            reservationId: null,
            microUsd: null,
            releasedSeenAt: null,
            settledAt: null,
            outcome: null,
            createdAt: new Date(),
            ...data,
          };
          this.owed.push(row);
          return { ...row };
        },
        findMany: async ({ where, take }: { where: Row; take: number }) =>
          this.owed
            .filter((row) => matches(row, where))
            .slice(0, take)
            .map((row) => ({ ...row })),
        updateMany: async ({ where, data }: { where: Row; data: Row }) =>
          update(this.owed, where, data),
      },
      liveUsageMonth: {
        upsert: async ({
          where,
          create,
          update: change,
        }: {
          where: { userId_month: { userId: string; month: string } };
          create: Row;
          update: Row;
        }) => {
          const existing = monthOf(where.userId_month.userId, where.userId_month.month);
          if (existing !== undefined) {
            apply(existing, change);
            return { ...existing };
          }
          const row: Row = { freeSecondsUsed: 0, paidSeconds: 0, ...create };
          this.months.push(row);
          return { ...row };
        },
        updateMany: async ({ where, data }: { where: Row; data: Row }) =>
          update(this.months, where, data),
      },
      liveBillingState: {
        upsert: async () => ({}),
        updateMany: async () => ({ count: 0 }),
        findUnique: async () => null,
      },
    };
  }
}
