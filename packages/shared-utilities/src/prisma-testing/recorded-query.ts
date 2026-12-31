import type { AnyExpression } from '@prisma/orm-postgres/relational-core/ast';

import type { DoubleContract, RecordedQuery } from './prisma-double.types';
import {
  assertDefined,
  describeCondition,
  mergeConditions,
  RecordedCondition,
  RecordedExpression,
} from './recorded-condition';

type Described = Record<string, unknown>;
type Callback = (...args: never[]) => unknown;

const COMPARISONS = ['lt', 'lte', 'gt', 'gte', 'in', 'notIn', 'like'] as const;

/** `fns.raw` as a value: `${column} + ${2}` reads back as `{ increment: 2 }`, anything else as its text. */
function describeRaw(strings: readonly string[], values: readonly unknown[]): Described {
  const [first, second] = values;
  const operator = strings[1]?.trim();
  const isField = typeof first === 'object' && first !== null && 'fieldName' in first;
  if (isField && strings[0]?.trim() === '' && values.length === 2 && strings[2]?.trim() === '') {
    if (operator === '+') return { increment: second };
    if (operator === '-') return { decrement: second };
  }
  const literal = /^([+-])\s*(\d+)$/.exec(operator ?? '');
  if (isField && strings[0]?.trim() === '' && values.length === 1 && literal !== null) {
    return { [literal[1] === '+' ? 'increment' : 'decrement']: Number(literal[2]) };
  }
  return { raw: strings.join('?'), values: values.map(plainValue) };
}

function plainValue(value: unknown): unknown {
  return typeof value === 'object' && value !== null && 'fieldName' in value
    ? `<${String(value.fieldName)}>`
    : value;
}

function rawTag(strings: TemplateStringsArray, ...values: unknown[]): unknown {
  return new RecordedExpression(describeRaw([...strings], values));
}

/** `fns` of a callback: `raw`, plus every named function recorded by its name and arguments. */
const FNS = new Proxy({} as Described, {
  get: (_target, name) =>
    name === 'raw'
      ? rawTag
      : (...args: unknown[]) => new RecordedExpression(describeFunction(String(name), args)),
});
const INDEXES = new Proxy({} as Described, { get: (_target, name) => `<index ${String(name)}>` });

function fieldAccessor(field: string): Described {
  const condition = (value: unknown): RecordedCondition =>
    new RecordedCondition({ [field]: value });
  const checked = (operator: string, value: unknown): unknown => {
    assertDefined(value, `${field}.${operator}`);
    return value;
  };
  return {
    fieldName: field,
    eq: (value: unknown) => condition(plainValue(checked('eq', value))),
    neq: (value: unknown) => condition({ not: plainValue(checked('neq', value)) }),
    ilike: (value: unknown) => condition(describeLike(checked('ilike', value), true)),
    isNull: () => condition(null),
    isNotNull: () => condition({ not: null }),
    asc: (options?: { nulls?: string }) => order(field, 'asc', options),
    desc: (options?: { nulls?: string }) => order(field, 'desc', options),
    ...Object.fromEntries(
      COMPARISONS.map((operator) => [
        operator,
        (value: unknown) =>
          condition(
            operator === 'like'
              ? describeLike(checked(operator, value), false)
              : { [operator]: plainValue(checked(operator, value)) },
          ),
      ]),
    ),
  };
}

function order(field: string, direction: string, options?: { nulls?: string }): Described {
  return { [field]: options?.nulls === undefined ? direction : { sort: direction, ...options } };
}

/** `%x%` reads back as `contains`, `x%` as `startsWith`, `%x` as `endsWith`, `x` as `equals`. */
function describeLike(value: unknown, isInsensitive: boolean): Described {
  const mode = isInsensitive ? { mode: 'insensitive' } : {};
  if (typeof value !== 'string') return { like: value, ...mode };
  const starts = value.startsWith('%');
  const ends = value.length > 1 && value.endsWith('%');
  if (starts && ends) return { contains: value.slice(1, -1), ...mode };
  if (ends) return { startsWith: value.slice(0, -1), ...mode };
  return starts ? { endsWith: value.slice(1), ...mode } : { equals: value, ...mode };
}

/** `fns.add(column, 2)` reads back as `{ increment: 2 }`; any other function by its name and arguments. */
function describeFunction(name: string, args: readonly unknown[]): Described {
  const [first, second] = args;
  const arithmetic: unknown = Reflect.get({ add: 'increment', subtract: 'decrement' }, name);
  const isField = typeof first === 'object' && first !== null && 'fieldName' in first;
  return typeof arithmetic === 'string' && isField
    ? { [arithmetic]: plainValue(second) }
    : { [name]: args.map(plainValue) };
}

/** One model of the contract: its fields and relations, and the reading of the callbacks written against it. */
export class RecordedModel {
  constructor(
    readonly contract: DoubleContract,
    readonly name: string,
  ) {}

  private get definition(): DoubleContract['domain']['namespaces']['public']['models'][string] {
    const model = Reflect.get(this.contract.domain.namespaces.public.models, this.name);
    if (model === undefined) throw new Error(`The contract has no model ${this.name}`);
    return model;
  }

  related(relation: string): RecordedModel {
    const target = Reflect.get(this.definition.relations ?? {}, relation);
    if (target === undefined) throw new Error(`${this.name} has no relation ${relation}`);
    return new RecordedModel(this.contract, target.to.model);
  }

  hasRelation(name: string): boolean {
    return Object.hasOwn(this.definition.relations ?? {}, name);
  }

  isToMany(relation: string): boolean {
    return (
      Reflect.get(this.definition.relations ?? {}, relation)?.cardinality.endsWith(':N') ?? false
    );
  }

  assertField(field: string): void {
    if (!Object.hasOwn(this.definition.fields, field)) {
      throw new Error(`${this.name} has no field ${field}`);
    }
  }

  /** The model argument of a `where`, `orderBy` or update callback. */
  accessor(): never {
    return new Proxy(
      {},
      {
        get: (_target, name) => {
          const member = String(name);
          if (this.hasRelation(member)) return this.relationAccessor(member);
          this.assertField(member);
          return fieldAccessor(member);
        },
      },
    ) as never;
  }

  private relationAccessor(relation: string): Described {
    const target = this.related(relation);
    const isToMany = this.isToMany(relation);
    const filter = (operator: 'some' | 'none' | 'every') => (condition?: unknown) => {
      const described = condition === undefined ? {} : target.condition(condition);
      if (isToMany) return new RecordedCondition({ [relation]: { [operator]: described } });
      return new RecordedCondition({
        [relation]: operator === 'some' ? described : { [operator]: described },
      });
    };
    return { some: filter('some'), none: filter('none'), every: filter('every') };
  }

  /** A `where` argument, object or callback, as a plain object. */
  condition(filter: unknown): Described {
    if (typeof filter === 'function') {
      const result = (filter as Callback)(this.accessor(), {
        fns: FNS,
        indexes: INDEXES,
      } as never) as AnyExpression | undefined;
      if (result === undefined)
        throw new Error(`A where callback on ${this.name} returned nothing`);
      return describeCondition(result);
    }
    if (typeof filter !== 'object' || filter === null) {
      throw new Error(`where on ${this.name} was given ${String(filter)}`);
    }
    if ('accept' in filter) return describeCondition(filter as unknown as AnyExpression);
    for (const [field, value] of Object.entries(filter)) {
      this.assertField(field);
      assertDefined(value, `${this.name}.${field}`);
    }
    return { ...filter };
  }

  order(input: unknown): Described[] {
    return (Array.isArray(input) ? input : [input]).map(
      (entry) =>
        (entry as Callback)(this.accessor(), { fns: FNS, indexes: INDEXES } as never) as Described,
    );
  }

  /** Written values: expressions read back as `{ increment }`, relation callbacks as the nested write. */
  values(input: unknown): Described {
    const data =
      typeof input === 'function'
        ? (input as Callback)(this.accessor(), { fns: FNS, indexes: INDEXES } as never)
        : input;
    return Object.fromEntries(
      Object.entries(data as Described).map(([field, value]) => {
        if (this.hasRelation(field)) return [field, this.relationWrite(field, value)];
        this.assertField(field);
        return [field, value instanceof RecordedExpression ? value.described : plainValue(value)];
      }),
    );
  }

  private relationWrite(relation: string, write: unknown): unknown {
    if (typeof write !== 'function') throw new Error(`${relation} is written with a callback`);
    const target = this.related(relation);
    const mutator = (where?: Described): Described => ({
      create: (rows: unknown) => {
        if (Array.isArray(rows) && rows.length === 0) {
          throw new Error(`Prisma 8 refuses a nested create of no ${target.name} rows`);
        }
        return {
          create: Array.isArray(rows) ? rows.map((row) => target.values(row)) : target.values(rows),
        };
      },
      connect: (criteria: unknown) => ({ connect: criteria }),
      disconnect: (criteria?: unknown) => ({ disconnect: criteria ?? true }),
      where: (filter: unknown) => mutator(target.condition(filter)),
      updateFirst: (data: unknown) => ({ update: { where, data: target.values(data) } }),
      updateAll: (data: unknown) => ({ updateMany: { where, data: target.values(data) } }),
      deleteFirst: () => ({ delete: where ?? true }),
      deleteAll: () => ({ deleteMany: where ?? {} }),
    });
    const written = (write as Callback)(mutator() as never);
    return Array.isArray(written) ? Object.assign({}, ...(written as Described[])) : written;
  }

  /** Whether a filter names every field of a primary key or unique constraint by equality. */
  isUniqueFilter(where: Described | undefined): boolean {
    if (where === undefined) return false;
    const { table, fields } = this.definition.storage;
    const storage = Reflect.get(this.contract.storage.namespaces.public.entries.table ?? {}, table);
    const columns = new Set(
      Object.entries(where)
        .filter(([, value]) => typeof value !== 'object')
        .map(([field]) => Reflect.get(fields, field)?.column),
    );
    const keys = [
      storage?.primaryKey?.columns,
      ...(storage?.uniques ?? []).map((unique) => unique.columns),
      ...(storage?.indexes ?? []).filter((index) => index.unique).map((index) => index.columns),
    ];
    return keys.some((key) => key?.every((column) => columns.has(column)) === true);
  }
}

export function addCondition(query: RecordedQuery, condition: Described): RecordedQuery {
  const where = query.where === undefined ? condition : mergeConditions([query.where, condition]);
  return { ...query, where };
}
