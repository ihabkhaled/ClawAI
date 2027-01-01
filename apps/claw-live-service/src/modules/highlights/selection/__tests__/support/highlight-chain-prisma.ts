// A small in-memory Prisma for the whole-chain spec: the operations and `where` shapes the real
// Highlight handlers use. It proves the wiring between the stages, not SQL: constraints, locks and
// the raw claim statement are only proven against a real Postgres.
import { randomUUID } from 'node:crypto';

import { prismaDouble } from '../../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { PrismaService } from '../../../../../infrastructure/database/prisma/prisma.service';

export type Row = Record<string, unknown>;

type Relation = { table: string; many: boolean; local: string; foreign: string };

function relation(table: string, many: boolean, local: string, foreign: string): Relation {
  return { table, many, local, foreign };
}

const RELATIONS = new Map<string, Map<string, Relation>>([
  ['highlightJob', new Map([['models', relation('highlightJobModel', true, 'id', 'jobId')]])],
  [
    'highlightClip',
    new Map([
      ['candidate', relation('highlightCandidate', false, 'candidateId', 'id')],
      ['renditions', relation('highlightRendition', true, 'id', 'clipId')],
      ['job', relation('highlightJob', false, 'jobId', 'id')],
    ]),
  ],
  ['highlightRendition', new Map([['clip', relation('highlightClip', false, 'clipId', 'id')]])],
]);

/** Every table the chain uses, with the column defaults the schema gives it. */
const DEFAULTS = new Map<string, Row>([
  [
    'highlightJob',
    {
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
      startedAt: null,
      finishedAt: null,
      sourceExpiresAt: null,
      clipsExpireAt: null,
      finishedEventPendingAt: null,
    },
  ],
  ['highlightJobModel', { supportsVision: false }],
  [
    'highlightStageRun',
    { status: 'PENDING', unitsTotal: 0, unitsDone: 0, errorCode: null, startedAt: null },
  ],
  [
    'highlightWorkUnit',
    {
      phase: 0,
      status: 'PENDING',
      attempts: 0,
      nextAttemptAt: null,
      input: {},
      result: null,
      errorCode: null,
    },
  ],
  ['highlightTombstone', {}],
  ['highlightAsset', { deletedAt: null, expiresAt: null }],
  ['highlightSignalBucket', {}],
  ['highlightTranscriptSegment', {}],
  ['highlightObservation', { events: [] }],
  ['highlightResearchNote', { url: null }],
  ['highlightProviderCost', {}],
  [
    'highlightCandidate',
    {
      evidence: [],
      localScore: 0,
      finalScore: null,
      rank: null,
      status: 'PROPOSED',
      details: null,
    },
  ],
  ['highlightVote', { category: null, comment: null, details: null }],
  [
    'highlightClip',
    {
      status: 'PENDING',
      title: '',
      description: '',
      tags: '',
      copyVersion: 1,
      editedByUser: false,
      explanation: null,
      captions: null,
      errorCode: null,
    },
  ],
  [
    'highlightRendition',
    {
      renderVersion: 1,
      status: 'PENDING',
      videoAssetId: null,
      thumbnailAssetId: null,
      captionsAssetId: null,
      errorCode: null,
    },
  ],
]);

const UNIQUE = new Map<string, string[]>([
  ['highlightStageRun', ['jobId', 'stage']],
  ['highlightWorkUnit', ['jobId', 'stage', 'unitKey']],
  ['highlightCandidate', ['jobId', 'candidateKey']],
  ['highlightObservation', ['jobId', 'unitKey', 'modelKey']],
  ['highlightProviderCost', ['idempotencyKey']],
]);

const OPERATORS = new Set(['in', 'notIn', 'not', 'lt', 'lte', 'gt', 'gte', 'startsWith']);

/** Columns are named at run time, so they are read and written through Reflect. */
function read(row: object, field: string): unknown {
  return Reflect.get(row, field) as unknown;
}

function asRow(value: unknown): Row {
  return (typeof value === 'object' && value !== null ? value : {}) as Row;
}

function comparable(value: unknown): number | string {
  return (value instanceof Date ? value.getTime() : value) as number | string;
}

function isOperators(value: unknown): boolean {
  const keys = value instanceof Date || Array.isArray(value) ? [] : Object.keys(asRow(value));
  return keys.length > 0 && keys.every((key) => OPERATORS.has(key));
}

function matchesOperator(actual: unknown, operator: string, operand: unknown): boolean {
  if (operator === 'in') return (operand as unknown[]).includes(actual);
  if (operator === 'notIn') return !(operand as unknown[]).includes(actual);
  if (operator === 'not') return comparable(actual) !== comparable(operand);
  if (operator === 'startsWith') return String(actual).startsWith(String(operand));
  if (actual === null || actual === undefined) return false;
  const left = comparable(actual);
  const right = comparable(operand);
  if (operator === 'lt') return left < right;
  if (operator === 'lte') return left <= right;
  return operator === 'gt' ? left > right : left >= right;
}

function matchesValue(actual: unknown, wanted: unknown): boolean {
  return isOperators(wanted)
    ? Object.entries(asRow(wanted)).every(([operator, operand]) =>
        matchesOperator(actual, operator, operand),
      )
    : comparable(actual) === comparable(wanted);
}

function nextValue(current: unknown, value: unknown): unknown {
  if (value instanceof Date || typeof value !== 'object' || value === null) return value;
  // `fns.raw`'null'::jsonb``: the JSON null a Json column holds.
  if ('raw' in value && value.raw === "'null'::jsonb") return null;
  if ('increment' in value) return (current as number) + (value.increment as number);
  if ('decrement' in value) return (current as number) - (value.decrement as number);
  return structuredClone(value);
}

function apply(row: Row, data: unknown): void {
  for (const [field, value] of Object.entries(asRow(data))) {
    if (value !== undefined) Reflect.set(row, field, nextValue(read(row, field), value));
  }
  Reflect.set(row, 'updatedAt', new Date());
}

function sortRows(rows: Row[], orderBy: unknown): Row[] {
  const given = Array.isArray(orderBy) ? orderBy : [orderBy ?? {}];
  const rules = given.flatMap((rule) => Object.entries(asRow(rule)));
  return [...rows].sort((first, second) => {
    for (const [field, direction] of rules) {
      const left = comparable(read(first, field));
      const right = comparable(read(second, field));
      if (left !== right) return (left < right ? -1 : 1) * (direction === 'desc' ? -1 : 1);
    }
    return (read(first, 'sequence') as number) - (read(second, 'sequence') as number);
  });
}

export class HighlightChainPrisma {
  private readonly tables = new Map<string, Row[]>();
  private order = 0;

  rows(table: string): Row[] {
    const rows = this.tables.get(table) ?? [];
    this.tables.set(table, rows);
    return rows;
  }

  client(): PrismaService {
    const client: Row = {
      $executeRaw: async () => 1,
      $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) =>
        this.claim(strings, values),
    };
    client['$transaction'] = async (work: (tx: unknown) => Promise<unknown>) => work(client);
    for (const table of DEFAULTS.keys()) {
      const operations = Object.entries(this.operations(table)).map(
        ([name, operation]) =>
          [name, async (args: unknown = {}) => operation(asRow(args))] as const,
      );
      Reflect.set(client, table, Object.fromEntries(operations));
    }
    return prismaDouble(client);
  }

  /** The claim statement of the lease repository: the oldest claimable job. */
  private claim(strings: TemplateStringsArray, values: unknown[]): Row[] {
    if (!strings.join(' ').includes('SKIP LOCKED')) throw new Error('chain prisma: unknown SQL');
    const [owner, leaseSeconds, { value: statuses }, ignoreResumeAt] = values as [
      string,
      number,
      { value: string[] },
      boolean,
    ];
    const now = Date.now();
    const free = (value: unknown): boolean => value === null || (value as Date).getTime() <= now;
    const row = this.rows('highlightJob').find(
      (job) =>
        statuses.includes(read(job, 'status') as string) &&
        free(read(job, 'leaseExpiresAt')) &&
        (ignoreResumeAt || free(read(job, 'resumeAt'))),
    );
    if (row === undefined) return [];
    apply(row, {
      generation: { increment: 1 },
      staleClaims: { increment: 1 },
      leaseOwner: owner,
      leaseExpiresAt: new Date(now + leaseSeconds * 1_000),
    });
    const { id, generation, status, staleClaims } = row;
    return [{ id, generation, status, staleClaims }];
  }

  private related(table: string, row: Row, name: string): Row[] {
    const link = RELATIONS.get(table)?.get(name);
    if (link === undefined) throw new Error(`chain prisma: unknown relation ${table}.${name}`);
    return this.rows(link.table).filter(
      (other) => read(other, link.foreign) === read(row, link.local),
    );
  }

  private matches(table: string, row: Row, where: unknown): boolean {
    return Object.entries(asRow(where)).every(([field, wanted]) => {
      if (wanted === undefined) return true;
      if (field === 'OR') return (wanted as Row[]).some((part) => this.matches(table, row, part));
      if (field === 'AND') return (wanted as Row[]).every((part) => this.matches(table, row, part));
      const link = RELATIONS.get(table)?.get(field);
      if (link !== undefined) {
        return this.related(table, row, field).some((other) =>
          this.matches(link.table, other, wanted),
        );
      }
      // A compound unique key such as jobId_stage.
      if (field.includes('_') && !(field in row)) return this.matches(table, row, wanted);
      return matchesValue(read(row, field) ?? null, wanted);
    });
  }

  /** The row with every relation its include or select names. */
  private shape(table: string, row: Row, args: Row): Row {
    const copy: Row = { ...row };
    const wanted = { ...asRow(read(args, 'select')), ...asRow(read(args, 'include')) };
    for (const [name, spec] of Object.entries(wanted)) {
      const link = RELATIONS.get(table)?.get(name);
      if (link === undefined || spec === false) continue;
      const nested = asRow(spec);
      const found = sortRows(this.related(table, row, name), read(nested, 'orderBy')).map((other) =>
        this.shape(link.table, other, nested),
      );
      Reflect.set(copy, name, link.many ? found : (found[0] ?? null));
    }
    return copy;
  }

  private insert(table: string, data: unknown): Row {
    const { models, ...fields } = asRow(data);
    this.order += 1;
    const row: Row = {
      id: randomUUID(),
      createdAt: new Date(Date.now() + this.order),
      updatedAt: new Date(),
      sequence: this.order,
      ...structuredClone(DEFAULTS.get(table) ?? {}),
    };
    apply(row, fields);
    this.rows(table).push(row);
    for (const model of (read(asRow(models), 'create') as Row[] | undefined) ?? []) {
      this.insert('highlightJobModel', { ...model, jobId: read(row, 'id') });
    }
    return row;
  }

  private find(table: string, args: Row): Row[] {
    const where = read(args, 'where');
    const found = this.rows(table).filter((row) => this.matches(table, row, where));
    return sortRows(found, read(args, 'orderBy'));
  }

  private createMany(table: string, args: Row): { count: number } {
    const keys = UNIQUE.get(table) ?? ['id'];
    let count = 0;
    for (const data of read(args, 'data') as Row[]) {
      const same = this.rows(table).some((row) =>
        keys.every((key) => read(data, key) !== undefined && read(row, key) === read(data, key)),
      );
      if (same && read(args, 'skipDuplicates') !== true) {
        throw new Error(`chain prisma: duplicate ${table}`);
      }
      if (same) continue;
      this.insert(table, data);
      count += 1;
    }
    return { count };
  }

  private updateAll(table: string, args: Row): Row[] {
    return this.find(table, { where: read(args, 'where') }).map((row) => {
      apply(row, read(args, 'data'));
      return { ...row };
    });
  }

  private updateOne(table: string, args: Row): Row {
    const [row] = this.find(table, { where: read(args, 'where') });
    if (row === undefined) throw new Error(`chain prisma: ${table} not found`);
    apply(row, read(args, 'data'));
    return this.shape(table, row, args);
  }

  private upsert(table: string, args: Row): Row {
    const where = read(args, 'where');
    if (this.find(table, { where }).length === 0) {
      return this.shape(table, this.insert(table, read(args, 'create')), args);
    }
    return this.updateOne(table, {
      where,
      data: read(args, 'update'),
      select: read(args, 'select'),
    });
  }

  private deleteMany(table: string, args: Row): { count: number } {
    const doomed = new Set(this.find(table, { where: read(args, 'where') }));
    this.tables.set(
      table,
      this.rows(table).filter((row) => !doomed.has(row)),
    );
    return { count: doomed.size };
  }

  /** Only the asset bytes of each job, which is the one grouping the chain asks for. */
  private groupBy(table: string, args: Row): unknown[] {
    const totals = new Map<unknown, bigint>();
    for (const row of this.find(table, args)) {
      const jobId = read(row, 'jobId');
      totals.set(jobId, (totals.get(jobId) ?? 0n) + (read(row, 'bytes') as bigint));
    }
    return [...totals].map(([jobId, bytes]) => ({ jobId, _sum: { bytes } }));
  }

  private operations(table: string): Record<string, (args: Row) => unknown> {
    const first = (args: Row): Row | null => {
      const row = this.find(table, args)[0];
      return row === undefined ? null : this.shape(table, row, args);
    };
    return {
      findUnique: first,
      findFirst: first,
      findMany: (args) =>
        this.find(table, args)
          .slice(0, (read(args, 'take') as number | undefined) ?? Number.POSITIVE_INFINITY)
          .map((row) => this.shape(table, row, args)),
      count: (args) => this.find(table, args).length,
      create: (args) => ({ ...this.insert(table, read(args, 'data')) }),
      createMany: (args) => this.createMany(table, args),
      update: (args) => this.updateOne(table, args),
      updateMany: (args) => ({ count: this.updateAll(table, args).length }),
      updateManyAndReturn: (args) => this.updateAll(table, args),
      upsert: (args) => this.upsert(table, args),
      deleteMany: (args) => this.deleteMany(table, args),
      groupBy: (args) => this.groupBy(table, args),
    };
  }
}
