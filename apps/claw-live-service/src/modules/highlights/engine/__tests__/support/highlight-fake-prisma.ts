// An in-memory stand-in for the part of Prisma the Highlight engine and realtime use, so their
// specs run without a database. The same specs run against real Postgres when
// HIGHLIGHT_TEST_DATABASE_URL is set (see highlight-engine-world.ts); that run is what proves the
// raw claim SQL. Transactions are serialized and roll back on a throw, like row-locked writes.
import { randomUUID } from 'node:crypto';

import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

export type Row = Record<string, unknown>;
type Where = Record<string, unknown>;
type Args = Record<string, unknown>;

/** Row fields are named at run time, so they are read and written through Reflect. */
const read = (row: object, field: string): unknown => Reflect.get(row, field) as unknown;

const DEFAULTS: Record<string, () => Row> = {
  highlightJob: () => ({
    status: 'QUEUED',
    currentStage: null,
    progressPercent: 0,
    title: null,
    userNote: null,
    categories: [],
    visibility: 'PRIVATE',
    autoUpload: false,
    youtubeAccountId: null,
    publishDefaults: {},
    chargedMicroUsd: 0n,
    reservedDiskBytes: 0n,
    contextBrief: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    generation: 0,
    staleClaims: 0,
    resumeAt: null,
    pauseReason: null,
    cancelRequestedAt: null,
    deleteRequestedAt: null,
    failureCode: null,
    queuedAt: new Date(),
    startedAt: null,
    finishedAt: null,
    sourceExpiresAt: null,
    clipsExpireAt: null,
    finishedEventPendingAt: null,
  }),
  highlightWorkUnit: () => ({
    phase: 0,
    status: 'PENDING',
    attempts: 0,
    nextAttemptAt: null,
    input: {},
    result: null,
    errorCode: null,
  }),
  highlightStageRun: () => ({
    status: 'PENDING',
    unitsTotal: 0,
    unitsDone: 0,
    errorCode: null,
    startedAt: null,
    finishedAt: null,
  }),
  highlightClip: () => ({ status: 'PENDING' }),
  highlightCandidate: () => ({}),
  highlightTombstone: () => ({}),
  highlightJobModel: () => ({ supportsVision: false }),
};

const UNIQUE = new Map<string, string[]>([
  ['highlightWorkUnit', ['jobId', 'stage', 'unitKey']],
  ['highlightStageRun', ['jobId', 'stage']],
]);
const DEFAULTS_BY_TABLE = (table: string): Row =>
  new Map(Object.entries(DEFAULTS)).get(table)?.() ?? {};

function isOperator(value: unknown): value is Row {
  return (
    typeof value === 'object' && value !== null && !(value instanceof Date) && !Array.isArray(value)
  );
}

function comparable(value: unknown): unknown {
  return value instanceof Date ? value.getTime() : value;
}

function matchesField(actual: unknown, wanted: unknown): boolean {
  if (!isOperator(wanted)) return comparable(actual) === comparable(wanted);
  return Object.entries(wanted).every(([operator, operand]) => {
    if (operator === 'in') return (operand as unknown[]).includes(actual);
    if (operator === 'not') return comparable(actual) !== comparable(operand);
    if (actual === null || actual === undefined) return false;
    if (operator === 'notIn') return !(operand as unknown[]).includes(actual);
    const left = comparable(actual) as number;
    const right = comparable(operand) as number;
    if (operator === 'lt') return left < right;
    if (operator === 'gt') return left > right;
    if (operator === 'gte') return left >= right;
    throw new Error(`fake prisma: unknown operator ${operator}`);
  });
}

function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([field, wanted]) => {
    if (field === 'OR') return (wanted as Where[]).some((part) => matches(row, part));
    if (field === 'AND') return (wanted as Where[]).every((part) => matches(row, part));
    return matchesField(read(row, field), wanted);
  });
}

function nextValue(current: unknown, value: unknown): unknown {
  // `fns.raw`'null'::jsonb``: the JSON null a Json column holds.
  if (isOperator(value) && value['raw'] === "'null'::jsonb") return null;
  if (isOperator(value) && 'increment' in value) {
    return (current as number) + (value['increment'] as number);
  }
  if (isOperator(value) && 'decrement' in value) {
    return (current as number) - (value['decrement'] as number);
  }
  return value;
}

function apply(row: Row, data: Row): void {
  for (const [field, value] of Object.entries(data)) {
    if (value !== undefined) Reflect.set(row, field, nextValue(read(row, field), value));
  }
  row['updatedAt'] = new Date();
}

export class FakeHighlightPrisma {
  private tables = new Map<string, Row[]>();
  private queue: Promise<unknown> = Promise.resolve();
  private order = 0;

  rows(table: string): Row[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  /** The client engine code receives: every call waits its turn behind open transactions. */
  client(): unknown {
    return prismaDouble(
      this.build((work) => this.serialize(work), {
        $transaction: (run: (tx: unknown) => Promise<unknown>) =>
          this.serialize(async () => {
            const before = this.snapshot();
            try {
              return await run(this.build((work) => work(), {}));
            } catch (error: unknown) {
              this.tables = before;
              throw error;
            }
          }),
        $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) =>
          this.serialize(async () => this.claim(strings, values)),
      }) as object,
    );
  }

  private serialize<TResult>(work: () => Promise<TResult>): Promise<TResult> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => {});
    return next;
  }

  private snapshot(): Map<string, Row[]> {
    return new Map([...this.tables].map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]));
  }

  /** The claim statement of HighlightLeaseRepository: the oldest claimable job. */
  private claim(strings: TemplateStringsArray, values: unknown[]): Row[] {
    if (!strings.join(' ').includes('SKIP LOCKED')) throw new Error('fake prisma: unknown SQL');
    const [owner, leaseSeconds, { value: statuses }, ignoreResumeAt] = values as [
      string,
      number,
      { value: string[] },
      boolean,
    ];
    const now = Date.now();
    const free = (value: unknown): boolean => value === null || (value as Date).getTime() <= now;
    const row = this.rows('highlightJob')
      .filter(
        (job) =>
          statuses.includes(job['status'] as string) &&
          free(job['leaseExpiresAt']) &&
          (ignoreResumeAt || free(job['resumeAt'])),
      )
      .sort(
        (first, second) =>
          (first['queuedAt'] as Date).getTime() - (second['queuedAt'] as Date).getTime(),
      )[0];
    if (row === undefined) return [];
    apply(row, {
      generation: { increment: 1 },
      staleClaims: { increment: 1 },
      leaseOwner: owner,
      leaseExpiresAt: new Date(now + leaseSeconds * 1000),
    });
    const { id, generation, status, staleClaims } = row;
    return [{ id, generation, status, staleClaims }];
  }

  private build(
    turn: (work: () => Promise<unknown>) => Promise<unknown>,
    extra: Record<string, unknown>,
  ): unknown {
    const models = Object.keys(DEFAULTS).map((table) => [
      table,
      Object.fromEntries(
        Object.entries(this.operations(table)).map(([name, operation]) => [
          name,
          (args: Args = {}) => turn(async () => operation(args)),
        ]),
      ),
    ]);
    return { ...Object.fromEntries(models), ...extra };
  }

  private shape(table: string, row: Row, args: Args): Row {
    const copy: Row = { ...row };
    const include = args['include'] as Row | undefined;
    if (table === 'highlightJob' && include?.['models']) {
      copy['models'] = this.rows('highlightJobModel').filter(
        (model) => model['jobId'] === row['id'],
      );
    }
    return copy;
  }

  private insert(table: string, data: Row): Row {
    const { models, ...fields } = data;
    this.order += 1;
    const row: Row = {
      id: randomUUID(),
      createdAt: new Date(Date.now() + this.order),
      updatedAt: new Date(),
      ...DEFAULTS_BY_TABLE(table),
      ...fields,
    };
    this.rows(table).push(row);
    const nested = (models as { create?: Row[] } | undefined)?.create ?? [];
    for (const model of nested) this.insert('highlightJobModel', { ...model, jobId: row['id'] });
    return row;
  }

  private operations(table: string): Record<string, (args: Args) => unknown> {
    const find = (args: Args): Row[] =>
      this.rows(table).filter((row) => matches(row, args['where'] as Where));
    const one = (args: Args): Row | undefined => find(args)[0];
    const updateOne = (args: Args): Row => {
      const row = one(args);
      if (row === undefined) throw new Error(`fake prisma: ${table} not found`);
      apply(row, args['data'] as Row);
      return this.shape(table, row, args);
    };
    const updateAll = (args: Args): Row[] =>
      find(args).map((row) => {
        apply(row, args['data'] as Row);
        return { ...row };
      });
    return {
      findUnique: (args) => {
        const row = one(args);
        return row === undefined ? null : this.shape(table, row, args);
      },
      findFirst: (args) => {
        const row = one(args);
        return row === undefined ? null : this.shape(table, row, args);
      },
      findMany: (args) =>
        find(args)
          .sort(
            (first, second) =>
              Number(first['phase'] ?? 0) - Number(second['phase'] ?? 0) ||
              (first['createdAt'] as Date).getTime() - (second['createdAt'] as Date).getTime(),
          )
          .map((row) => this.shape(table, row, args)),
      count: (args) => find(args).length,
      create: (args) => ({ ...this.insert(table, args['data'] as Row) }),
      createMany: (args) => {
        const keys = UNIQUE.get(table) ?? ['id'];
        let count = 0;
        for (const data of args['data'] as Row[]) {
          const same = this.rows(table).some((row) =>
            keys.every((key) => read(row, key) === read(data, key)),
          );
          if (same && args['skipDuplicates'] === true) continue;
          this.insert(table, data);
          count += 1;
        }
        return { count };
      },
      update: updateOne,
      updateMany: (args) => ({ count: updateAll(args).length }),
      updateManyAndReturn: updateAll,
      upsert: (args) =>
        one(args) === undefined
          ? { ...this.insert(table, args['create'] as Row) }
          : updateOne({ where: args['where'], data: args['update'] }),
      deleteMany: (args) => {
        const doomed = new Set(find(args));
        this.tables.set(
          table,
          this.rows(table).filter((row) => !doomed.has(row)),
        );
        return { count: doomed.size };
      },
    };
  }
}
