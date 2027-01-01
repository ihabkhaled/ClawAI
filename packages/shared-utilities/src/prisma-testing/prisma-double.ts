import type { AnyExpression } from '@prisma/orm-postgres/relational-core/ast';

import type {
  DoubleContract,
  DoubleFunction,
  DoubleHandlers,
  RecordedQuery,
} from './prisma-double.types';
import { describeCondition, RecordedCondition } from './recorded-condition';
import { addCondition, RecordedModel } from './recorded-query';

type Described = Record<string, unknown>;
type Call = (args: unknown) => Promise<unknown>;
type Aggregates = Record<string, { fn: string; field?: string }>;

const AGGREGATES = ['count', 'sum', 'avg', 'min', 'max'] as const;

function camelCase(model: string): string {
  return model.charAt(0).toLowerCase() + model.slice(1);
}

function compact<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
}

/** The aggregate builder of a callback: each call records which function runs over which field. */
function aggregateBuilder(): never {
  return new Proxy(
    {},
    { get: (_target, name) => (field?: string) => compact({ fn: String(name), field }) },
  ) as never;
}

function aggregateArguments(spec: Aggregates): Described {
  const args: Record<string, Described | true> = {};
  for (const { fn, field } of Object.values(spec)) {
    const key = `_${aggregateKind(fn)}`;
    const held: unknown = Reflect.get(args, key);
    Reflect.set(args, key, { ...(typeof held === 'object' ? held : {}), [field ?? '_all']: true });
  }
  return args;
}

/** `sumBigInt` and `countBigInt` are `sum` and `count` answered without loss. */
function aggregateKind(fn: string): string {
  return AGGREGATES.find((kind) => fn.startsWith(kind)) ?? fn;
}

function aggregateResult(spec: Aggregates, row: Described): Described {
  return Object.fromEntries(
    Object.entries(spec).map(([alias, { fn, field }]) => {
      const group = Reflect.get(row, `_${aggregateKind(fn)}`) as unknown;
      return [
        alias,
        typeof group !== 'object' || group === null
          ? (group ?? null)
          : ((group as Described)[field ?? '_all'] ?? null),
      ];
    }),
  );
}

/** One query being built on one model. Every step returns a new object, as Prisma's collections do. */
class QueryDouble {
  constructor(
    private readonly model: RecordedModel,
    private readonly handlers: Described,
    private readonly recorded: RecordedQuery = {},
    private readonly groupFields: readonly string[] = [],
    private readonly groupCondition?: Described,
  ) {}

  /** What `optionalFilters` reads to check its field names. */
  get ctx(): unknown {
    return { context: { contract: this.model.contract } };
  }
  readonly namespaceId = 'public';
  get modelName(): string {
    return this.model.name;
  }

  private next(change: RecordedQuery): QueryDouble {
    return new QueryDouble(
      this.model,
      this.handlers,
      { ...this.recorded, ...change },
      this.groupFields,
      this.groupCondition,
    );
  }

  where(filter: unknown): QueryDouble {
    return this.next(addCondition(this.recorded, this.model.condition(filter)));
  }

  with(fragment: (query: QueryDouble) => unknown): QueryDouble {
    const result = fragment(this);
    return result instanceof QueryDouble ? result : this;
  }

  select(...fields: string[]): QueryDouble {
    for (const field of fields) this.model.assertField(field);
    return this.next({ select: Object.fromEntries(fields.map((field) => [field, true])) });
  }

  include(relation: string, refine?: (query: QueryDouble) => unknown): QueryDouble {
    const target = this.model.related(relation);
    const refined = refine?.(new IncludeDouble(target, {}));
    if (refined instanceof IncludedCount) {
      const held = this.recorded.include?.['_count'] as { select: Described } | undefined;
      const count = refined.where === undefined ? true : { where: refined.where };
      return this.next({
        include: {
          ...this.recorded.include,
          _count: { select: { ...held?.select, [relation]: count } },
        },
      });
    }
    const nested = refined instanceof QueryDouble ? refined.args() : {};
    const value = Object.keys(nested).length === 0 ? true : nested;
    return this.next({ include: { ...this.recorded.include, [relation]: value } });
  }

  orderBy(input: unknown): QueryDouble {
    const held = this.recorded.orderBy;
    const all = [...(held === undefined ? [] : [held].flat()), ...this.model.order(input)];
    const [only] = all;
    return this.next({ orderBy: all.length === 1 && only !== undefined ? only : all });
  }

  limit(take: number): QueryDouble {
    return this.next({ take });
  }

  offset(skip: number): QueryDouble {
    return this.next({ skip });
  }

  cursor(cursor: Record<string, unknown>): QueryDouble {
    return this.next({ cursor });
  }

  distinct(...distinct: string[]): QueryDouble {
    return this.next({ distinct });
  }

  distinctOn(...distinct: string[]): QueryDouble {
    return this.next({ distinct });
  }

  groupBy(...fields: string[]): QueryDouble {
    for (const field of fields) this.model.assertField(field);
    return new QueryDouble(this.model, this.handlers, this.recorded, fields);
  }

  /** A condition over aggregates reads back as `{ count: { gt: 1 } }`, or `{ sum: { cost: { gt: 1 } } }`. */
  having(predicate: (builder: never) => unknown): QueryDouble {
    const builder = new Proxy({}, { get: (_target, name) => havingOperand(String(name)) });
    const having = describeCondition(predicate(builder as never) as AnyExpression);
    return new QueryDouble(this.model, this.handlers, this.recorded, this.groupFields, having);
  }

  /** The query as the handlers receive it: with a `select`, included relations sit inside it. */
  args(): RecordedQuery {
    const { select, include, ...rest } = this.recorded;
    return select === undefined
      ? compact({ ...rest, include })
      : { ...rest, select: { ...select, ...include } };
  }

  private handler(...names: string[]): Call {
    const name = names.find(
      (candidate) => typeof Reflect.get(this.handlers, candidate) === 'function',
    );
    if (name === undefined) {
      throw new Error(`The spec has no ${this.model.name} handler for ${names.join(' or ')}`);
    }
    return async (args) =>
      (Reflect.get(this.handlers, name) as DoubleFunction).apply(this.handlers, [args as never]);
  }

  private written(): Described {
    const { where } = this.recorded;
    if (where === undefined) {
      throw new Error(`Prisma 8 refuses a write on ${this.model.name} without a filter`);
    }
    return where;
  }

  /** A to-many count comes back as a number under the relation's own name. */
  private row(value: unknown): unknown {
    if (typeof value !== 'object' || value === null || !('_count' in value)) return value;
    const { _count: counts, ...row } = value as Described;
    return this.recorded.include?.['_count'] === undefined
      ? value
      : { ...row, ...(counts as Described) };
  }

  async all(): Promise<unknown[]> {
    const rows = (await this.handler('findMany')(this.args())) as unknown[] | undefined;
    return (rows ?? []).map((row) => this.row(row));
  }

  async first(filter?: unknown): Promise<unknown> {
    if (filter !== undefined) return this.where(filter).first();
    const names = this.model.isUniqueFilter(this.recorded.where)
      ? ['findUnique', 'findFirst']
      : ['findFirst', 'findUnique'];
    return this.row((await this.handler(...names)(this.args())) ?? null);
  }

  async create(data: unknown): Promise<unknown> {
    return this.row(
      await this.handler('create')(compact({ ...this.args(), data: this.model.values(data) })),
    );
  }

  async createAll(rows: unknown[], options?: { onConflict?: unknown }): Promise<unknown[]> {
    const created = await this.handler('createManyAndReturn')(this.createMany(rows, options));
    return (created as unknown[] | undefined) ?? [];
  }

  async createAndCount(rows: unknown[], options?: { onConflict?: unknown }): Promise<number> {
    return countOf(await this.handler('createMany')(this.createMany(rows, options)));
  }

  private createMany(rows: unknown[], options?: object): Described {
    const data = rows.map((row) => this.model.values(row));
    return typeof options === 'object' ? { data, skipDuplicates: true } : { data };
  }

  async updateFirst(data: unknown): Promise<unknown> {
    const where = this.written();
    const args = { ...this.args(), where, data: this.model.values(data) };
    return this.row((await this.handler('update')(args)) ?? null);
  }

  async updateAll(data: unknown): Promise<unknown[]> {
    const args = { ...this.args(), where: this.written(), data: this.model.values(data) };
    return ((await this.handler('updateManyAndReturn')(args)) as unknown[] | undefined) ?? [];
  }

  async updateAndCount(data: unknown): Promise<number> {
    const args = { where: this.written(), data: this.model.values(data) };
    return countOf(await this.handler('updateMany')(args));
  }

  async deleteFirst(): Promise<unknown> {
    return (await this.handler('delete')({ ...this.args(), where: this.written() })) ?? null;
  }

  async deleteAll(): Promise<unknown[]> {
    const args = { ...this.args(), where: this.written() };
    return ((await this.handler('deleteManyAndReturn')(args)) as unknown[] | undefined) ?? [];
  }

  async deleteAndCount(): Promise<number> {
    return countOf(await this.handler('deleteMany')({ where: this.written() }));
  }

  /** The handler sees the conflicting key as `where`, filled from the values that would be created. */
  async upsert(input: {
    create: unknown;
    update: unknown;
    conflictOn?: readonly string[];
  }): Promise<unknown> {
    const create = this.model.values(input.create);
    const conflictOn = input.conflictOn ?? ['id'];
    const where = Object.fromEntries(
      conflictOn.map((field) => [field, Reflect.get(create, field) as unknown]),
    );
    const update = this.model.values(input.update);
    return this.row(await this.handler('upsert')({ ...this.args(), where, create, update }));
  }

  /** A single count goes to the spec's `count` handler, everything else to `aggregate` or `groupBy`. */
  async aggregate(select: (builder: never) => Aggregates): Promise<unknown> {
    const spec = select(aggregateBuilder());
    const { where } = this.recorded;
    if (this.groupFields.length > 0) return this.aggregateGroups(spec);
    const [only, ...others] = Object.entries(spec);
    if (
      only !== undefined &&
      others.length === 0 &&
      aggregateKind(only[1].fn) === 'count' &&
      typeof this.handlers['count'] === 'function'
    ) {
      return { [only[0]]: (await this.handler('count')(compact({ where }))) ?? 0 };
    }
    const row = await this.handler('aggregate')(compact({ where, ...aggregateArguments(spec) }));
    return aggregateResult(spec, (row ?? {}) as Described);
  }

  private async aggregateGroups(spec: Aggregates): Promise<unknown[]> {
    const rows = (await this.handler('groupBy')(
      compact({
        by: [...this.groupFields],
        ...this.recorded,
        having: this.groupCondition,
        ...aggregateArguments(spec),
      }),
    )) as Described[] | undefined;
    return (rows ?? []).map((row) => ({
      ...Object.fromEntries(
        this.groupFields.map((field) => [field, Reflect.get(row, field) as unknown]),
      ),
      ...aggregateResult(spec, row),
    }));
  }

  forUpdate = (options?: Described): QueryDouble => this.lock('update', options);
  forNoKeyUpdate = (options?: Described): QueryDouble => this.lock('no key update', options);
  forShare = (options?: Described): QueryDouble => this.lock('share', options);
  forKeyShare = (options?: Described): QueryDouble => this.lock('key share', options);

  private lock(mode: string, options: Described = {}): QueryDouble {
    return this.next({ lock: { mode, ...options } });
  }
}

class IncludedCount {
  constructor(readonly where: Described | undefined) {}
}

/** The query inside an `include` callback: it is described, never run, except that `count()` marks a count. */
class IncludeDouble extends QueryDouble {
  constructor(
    private readonly target: RecordedModel,
    private readonly query: RecordedQuery,
  ) {
    super(target, {}, query);
  }

  override where(filter: unknown): QueryDouble {
    return new IncludeDouble(this.target, addCondition(this.query, this.target.condition(filter)));
  }

  count(): IncludedCount {
    return new IncludedCount(this.query.where);
  }
}

const HAVING_OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte'] as const;

function havingOperand(fn: string): (field?: string) => Described {
  return (field) =>
    Object.fromEntries(
      HAVING_OPERATORS.map((operator) => [
        operator,
        (value: unknown) => {
          const compared = { [operator]: value };
          return new RecordedCondition({
            [fn]: field === undefined ? compared : { [field]: compared },
          });
        },
      ]),
    );
}

function countOf(result: unknown): number {
  return typeof result === 'number' ? result : ((result as { count?: number } | null)?.count ?? 0);
}

type RawPlan = { strings: string[]; values: unknown[]; isRead: boolean };

/** ``raw.sql`…``` keeps its text and values until `query` or `execute` runs the built plan. */
function rawSql(strings: TemplateStringsArray, ...values: unknown[]): Described {
  const plan = (isRead: boolean): Described => ({
    build: () => ({ strings: [...strings], values, isRead }),
  });
  return { returnsRow: () => plan(true), affectedCount: () => plan(false), ...plan(false) };
}

/**
 * Stands in for a service's `PrismaService` in a unit test. `handlers` is what the spec already keeps per
 * model (`{ connector: { findMany: vi.fn() } }`): each Prisma 8 query runs the matching handler with one
 * plain object that says what was asked, and the handler's answer becomes the query's answer.
 *
 * It checks a query against the service's real contract, and is as strict as Prisma 8: an unknown field, an
 * `undefined` filter or a write without a filter fails the test. It does not run SQL; the services check it against real PostgreSQL in
 * their `*.pg.spec.ts` and `*.postgres.spec.ts` specs.
 *
 * Handler names: `findMany` (all), `findUnique`/`findFirst` (first), `create`, `createMany`
 * (createAndCount), `createManyAndReturn` (createAll), `update` (updateFirst), `updateMany`
 * (updateAndCount), `updateManyAndReturn` (updateAll), `delete` (deleteFirst), `deleteMany`
 * (deleteAndCount), `deleteManyAndReturn` (deleteAll), `upsert`, `count`, `aggregate`, `groupBy`; and
 * `$transaction`, `$queryRaw`, `$executeRaw` for the client itself.
 */
export function createPrismaDouble<Client = never>(contract: unknown, handlers: object): Client {
  const typed = contract as DoubleContract;
  const byModel = handlers as DoubleHandlers;
  const models = new Proxy(
    {},
    {
      get: (_target, name) =>
        new QueryDouble(
          new RecordedModel(typed, String(name)),
          (byModel[camelCase(String(name))] ?? {}) as Described,
        ),
    },
  );
  const client = {
    orm: { public: models },
    raw: { sql: rawSql },
    query: async (plan: RawPlan) => runRaw(byModel, '$queryRaw', plan, []),
    execute: async (plan: RawPlan) => {
      const result = await runRaw(byModel, plan.isRead ? '$queryRaw' : '$executeRaw', plan, 0);
      return plan.isRead ? result : { affectedRows: countOf(result) };
    },
    transaction: async (work: (tx: unknown) => Promise<unknown>, options?: unknown) => {
      const run = byModel['$transaction'];
      if (typeof run !== 'function') return work(client);
      const onTransaction = async (inner: unknown): Promise<unknown> =>
        work(inner === undefined ? client : createPrismaDouble(contract, inner as object));
      const args = options === undefined ? [onTransaction] : [onTransaction, options];
      return (run as DoubleFunction).apply(byModel, args as never[]);
    },
  };
  return client as Client;
}

async function runRaw(
  handlers: DoubleHandlers,
  name: string,
  plan: RawPlan,
  empty: unknown,
): Promise<unknown> {
  const run: unknown = Reflect.get(handlers, name);
  if (typeof run !== 'function') throw new Error(`The spec has no ${name} handler`);
  return (
    (await (run as DoubleFunction).apply(handlers, [plan.strings, ...plan.values] as never[])) ??
    empty
  );
}
