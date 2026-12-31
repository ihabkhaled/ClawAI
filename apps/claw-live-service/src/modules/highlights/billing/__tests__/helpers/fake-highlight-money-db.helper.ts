import { randomUUID } from 'node:crypto';

import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

// The few Prisma calls the billing and model repositories make, over plain arrays. Transactions run
// one at a time (the job row lock) and roll back on a throw; unique columns raise SQLSTATE 23505.

type Row = Record<string, unknown>;

class UniqueViolation extends Error {
  readonly sqlState = '23505';
}

function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'OR') return (expected as Row[]).some((part) => matches(row, part));
    if (key === 'AND') return (expected as Row[]).every((part) => matches(row, part));
    const actual: unknown = Reflect.get(row, key);
    if (expected === null || typeof expected !== 'object' || expected instanceof Date) {
      return actual === expected;
    }
    const condition = expected as { gte?: Date; lt?: Date; startsWith?: string; in?: unknown[] };
    if (condition.in !== undefined) return condition.in.includes(actual);
    if (condition.startsWith !== undefined) {
      return typeof actual === 'string' && actual.startsWith(condition.startsWith);
    }
    return condition.gte === undefined
      ? condition.lt !== undefined && actual !== null && (actual as Date) < condition.lt
      : (actual as Date) >= condition.gte;
  });
}

class Table {
  rows: Row[] = [];

  constructor(
    private readonly uniques: readonly string[],
    private readonly defaults: () => Row = () => ({}),
  ) {}

  insert(data: Row): Row {
    const row: Row = { id: randomUUID(), createdAt: new Date(), ...this.defaults(), ...data };
    for (const column of this.uniques) {
      const value: unknown = Reflect.get(row, column);
      if (value !== null && this.rows.some((other) => Reflect.get(other, column) === value)) {
        throw new UniqueViolation(column);
      }
    }
    this.rows.push(row);
    return { ...row };
  }

  find(where: Row): Row | null {
    const found = this.rows.find((row) => matches(row, where));
    return found === undefined ? null : { ...found };
  }

  api(): Row {
    return {
      findUnique: async ({ where }: { where: Row }) => this.find(where),
      findFirst: async ({ where }: { where: Row }) => this.find(where),
      findMany: async ({ where }: { where: Row }) =>
        this.rows.filter((row) => matches(row, where)).map((row) => ({ ...row })),
      update: async ({ where, data }: { where: Row; data: Row }) => {
        const found = this.rows.find((row) => matches(row, where));
        return found === undefined ? null : { ...Object.assign(found, data) };
      },
      create: async ({ data }: { data: Row }) => this.insert(data),
      createMany: async ({ data }: { data: Row[] }) => {
        let count = 0;
        for (const entry of data) {
          try {
            this.insert(entry);
            count += 1;
          } catch (error: unknown) {
            if (!(error instanceof UniqueViolation)) throw error;
          }
        }
        return { count };
      },
      updateMany: async ({ where, data }: { where: Row; data: Row }) => {
        const found = this.rows.filter((row) => matches(row, where));
        for (const row of found) Object.assign(row, data);
        return { count: found.length };
      },
      count: async ({ where }: { where: Row }) =>
        this.rows.filter((row) => matches(row, where)).length,
      deleteMany: async ({ where }: { where: Row }) => {
        const before = this.rows.length;
        this.rows = this.rows.filter((row) => !matches(row, where));
        return { count: before - this.rows.length };
      },
      aggregate: async ({ where, _sum }: { where: Row; _sum: Row }) => {
        const column = Object.keys(_sum)[0] ?? '';
        const values = this.rows
          .filter((row) => matches(row, where))
          .map((row): unknown => Reflect.get(row, column))
          .filter((value): value is bigint => typeof value === 'bigint');
        const total = values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0n);
        return { _sum: { [column]: total } };
      },
    };
  }
}

export class FakeHighlightMoneyDb {
  readonly jobs = new Table(['id']);
  readonly reservations = new Table(['activeKey'], () => ({
    paygReservationId: null,
    countedMicroUsd: null,
    settledAt: null,
  }));
  readonly charges = new Table(['idempotencyKey']);
  readonly owed = new Table(['chargeKey'], () => ({ settledAt: null, releasedSeenAt: null }));
  /** ADR-255: the models that replaced a pick that could not answer. */
  readonly pickReplacements = new Table([]);
  readonly modelCalls = new Table(['requestId'], () => ({ pendingSettlement: null }));
  readonly providerCosts = new Table(['idempotencyKey'], () => ({
    freeJob: false,
    absorbedUserId: null,
    unusableReply: false,
  }));
  /** Set to make the next transaction commit and then lose its answer. */
  loseNextCommitAnswer = false;
  private queue: Promise<unknown> = Promise.resolve();

  addJob(overrides: Row = {}): Row {
    return this.jobs.insert({
      id: 'job1',
      userId: 'user1',
      status: 'RUNNING',
      generation: 1,
      leaseExpiresAt: new Date(Date.now() + 60_000),
      approvedMaxMicroUsd: 1_000_000n,
      chargedMicroUsd: 0n,
      policyVersion: 1,
      cancelRequestedAt: null,
      deleteRequestedAt: null,
      ...overrides,
    });
  }

  job(id = 'job1'): Row {
    return this.jobs.find({ id }) ?? {};
  }

  setJob(changes: Row, id = 'job1'): void {
    for (const row of this.jobs.rows) {
      if (row['id'] === id) Object.assign(row, changes);
    }
  }

  asPrisma(): PrismaService {
    return prismaDouble(this.handlers());
  }

  /** The handlers behind `asPrisma`, for a fake that adds tables of its own. */
  handlers(): Row {
    const client = this.client();
    return {
      ...client,
      $transaction: <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
        const run = this.queue.then(() => this.atomically(() => work(client)));
        this.queue = run.catch(() => null);
        return run;
      },
    };
  }

  private async atomically<T>(work: () => Promise<T>): Promise<T> {
    const tables = [
      this.jobs,
      this.reservations,
      this.charges,
      this.modelCalls,
      this.providerCosts,
      this.owed,
    ];
    const before = tables.map((table) => table.rows.map((row) => ({ ...row })));
    let result: T;
    try {
      result = await work();
    } catch (error: unknown) {
      for (const [index, table] of tables.entries()) {
        table.rows = before.at(index) ?? [];
      }
      throw error;
    }
    if (this.loseNextCommitAnswer && this.charges.rows.length > (before[2]?.length ?? 0)) {
      this.loseNextCommitAnswer = false;
      throw new Error('connection lost after COMMIT');
    }
    return result;
  }

  private client(): Row {
    const reservationJob = (row: Row): Row => ({ ...row, job: this.job(row['jobId'] as string) });
    return {
      $queryRaw: async () => [],
      // The advisory lock: transactions here already run one at a time.
      $executeRaw: async () => 0,
      highlightUsageCharge: this.charges.api(),
      liveOwedCharge: this.owed.api(),
      highlightModelCall: this.modelCalls.api(),
      highlightProviderCost: this.providerCosts.api(),
      highlightPickReplacement: this.pickReplacements.api(),
      highlightJob: {
        findUnique: async ({ where }: { where: Row }) => this.jobs.find(where),
        findFirst: async ({ where }: { where: Row }) => this.jobs.find(where),
        update: async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { chargedMicroUsd: { increment: bigint } };
        }) => {
          const current = this.job(where.id)['chargedMicroUsd'] as bigint;
          this.setJob({ chargedMicroUsd: current + data.chargedMicroUsd.increment }, where.id);
          return this.job(where.id);
        },
      },
      highlightSpendReservation: {
        ...this.reservations.api(),
        findMany: async ({
          where,
          take,
        }: {
          where: {
            jobId?: string | { in: string[] };
            createdAt?: { lt: Date };
            job?: { OR: unknown[] };
          };
          take?: number;
        }) => {
          const { job: leaseFilter, ...columns } = where;
          const cutoff = columns.createdAt?.lt;
          return this.reservations.rows
            .filter((row) => matches(row, columns as Row))
            .map(reservationJob)
            .filter((row) => {
              if (leaseFilter === undefined || cutoff === undefined) return true;
              const lease = (row['job'] as Row)['leaseExpiresAt'] as Date | null;
              return lease === null || lease < cutoff;
            })
            .slice(0, take);
        },
      },
    };
  }
}
