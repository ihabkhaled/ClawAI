// An in-memory stand-in for the tables SCAN, TRANSCRIBE and OBSERVE write. `client` is used both as
// the Prisma service and as the fenced transaction. Unique keys are enforced, so a persist that is
// not safe to run twice fails here.
import { randomUUID } from 'node:crypto';

import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

export type FakeRow = Record<string, unknown>;
type Args = Record<string, unknown>;

const UNIQUE: Record<string, string[][]> = {
  highlightSignalBucket: [['jobId', 'bucketIndex']],
  highlightAsset: [['relativePath']],
  highlightTranscriptSegment: [['jobId', 'seq']],
  highlightProviderCost: [['idempotencyKey']],
  highlightObservation: [['jobId', 'unitKey', 'modelKey']],
  highlightResearchNote: [],
  highlightWorkUnit: [['jobId', 'stage', 'unitKey']],
  highlightJob: [['id']],
};

const read = (row: object, field: string): unknown => Reflect.get(row, field) as unknown;

function matchesValue(actual: unknown, wanted: unknown): boolean {
  if (typeof wanted !== 'object' || wanted === null) return actual === wanted;
  return Object.entries(wanted as FakeRow).every(([operator, operand]) => {
    if (operator === 'lt') return (actual as number) < (operand as number);
    if (operator === 'lte') return (actual as number) <= (operand as number);
    if (operator === 'gt') return (actual as number) > (operand as number);
    if (operator === 'gte') return (actual as number) >= (operand as number);
    if (operator === 'startsWith') return String(actual).startsWith(operand as string);
    if (operator === 'in') return (operand as unknown[]).includes(actual);
    throw new Error(`fake db: unknown operator ${operator}`);
  });
}

function matches(row: FakeRow, where: FakeRow = {}): boolean {
  return Object.entries(where).every(([field, wanted]) =>
    field.includes('_') ? matches(row, wanted as FakeRow) : matchesValue(read(row, field), wanted),
  );
}

export class HighlightAnalysisFakeDb {
  private readonly tables = new Map<string, FakeRow[]>();

  rows(table: string): FakeRow[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  insert(table: string, data: FakeRow): FakeRow {
    if (this.collides(table, data)) throw new Error(`fake db: unique violation on ${table}`);
    const row = { id: randomUUID(), createdAt: new Date(), ...data };
    this.rows(table).push(row);
    return row;
  }

  /** The handlers behind `client`, for a spec that makes one call fail. */
  readonly delegates = Object.fromEntries(
    Object.keys(UNIQUE).map((table) => [table, this.delegate(table)]),
  );

  readonly client = prismaDouble(this.delegates) as never;

  private collides(table: string, data: FakeRow): boolean {
    return (new Map(Object.entries(UNIQUE)).get(table) ?? []).some((keys) =>
      this.rows(table).some((row) => keys.every((key) => read(row, key) === read(data, key))),
    );
  }

  private find(table: string, args: Args): FakeRow[] {
    return this.rows(table).filter((row) => matches(row, args['where'] as FakeRow));
  }

  private delegate(table: string): Record<string, (args: Args) => Promise<unknown>> {
    const change = (rows: FakeRow[], data: FakeRow): void => {
      for (const row of rows) Object.assign(row, data);
    };
    return {
      findMany: async (args) => {
        const order = [args['orderBy'] ?? []].flat() as FakeRow[];
        const keys = order.map((entry) => Object.keys(entry)[0] ?? 'id');
        const found = this.find(table, args).sort((first, second) => {
          for (const key of keys) {
            const left = read(first, key) as number;
            const right = read(second, key) as number;
            if (left !== right) return left < right ? -1 : 1;
          }
          return 0;
        });
        return found.slice(0, (args['take'] as number | undefined) ?? found.length);
      },
      findFirst: async (args) => {
        const [entry] = [args['orderBy'] ?? []].flat() as FakeRow[];
        const [key, direction] = Object.entries(entry ?? { id: 'asc' })[0] ?? ['id', 'asc'];
        const sign = direction === 'desc' ? -1 : 1;
        const found = this.find(table, args).sort(
          (first, second) => sign * ((read(first, key) as number) - (read(second, key) as number)),
        );
        return found[0] ?? null;
      },
      findUnique: async (args) => this.find(table, args)[0] ?? null,
      createMany: async (args) => {
        let count = 0;
        for (const data of args['data'] as FakeRow[]) {
          if (args['skipDuplicates'] === true && this.collides(table, data)) continue;
          this.insert(table, data);
          count += 1;
        }
        return { count };
      },
      upsert: async (args) => {
        const [row] = this.find(table, args);
        if (row === undefined) return this.insert(table, args['create'] as FakeRow);
        change([row], args['update'] as FakeRow);
        return row;
      },
      update: async (args) => {
        const found = this.find(table, args);
        if (found.length === 0) throw new Error(`fake db: ${table} not found`);
        change(found, args['data'] as FakeRow);
        return found[0];
      },
      updateMany: async (args) => {
        const found = this.find(table, args);
        change(found, args['data'] as FakeRow);
        return { count: found.length };
      },
      deleteMany: async (args) => {
        const doomed = new Set(this.find(table, args));
        this.tables.set(
          table,
          this.rows(table).filter((row) => !doomed.has(row)),
        );
        return { count: doomed.size };
      },
    };
  }
}
