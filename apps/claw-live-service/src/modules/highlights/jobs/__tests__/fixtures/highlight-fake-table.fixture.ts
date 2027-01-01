/**
 * An in-memory Prisma delegate that applies the real `where` clauses of the repositories, so the
 * access matrix tests their owner scoping and not a hand-written copy of it. An operator it does not
 * know throws: a filter is never silently ignored.
 */
export type FakeRow = Record<string, unknown>;

type Args = {
  where?: FakeRow;
  data?: FakeRow;
  create?: FakeRow;
  update?: FakeRow;
  take?: number;
  orderBy?: FakeRow | FakeRow[];
  _sum?: Record<string, boolean>;
  _max?: Record<string, boolean>;
};

const OPERATORS = new Set(['in', 'not', 'notIn', 'lt', 'lte', 'gt', 'gte', 'some', 'none']);

function isPlainObject(value: unknown): value is FakeRow {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

function comparable(value: unknown): unknown {
  return value instanceof Date ? value.getTime() : value;
}

function ordered(left: unknown, right: unknown): number {
  const first = comparable(left);
  const second = comparable(right);
  if (first === second) return 0;
  return (first as number | string) < (second as number | string) ? -1 : 1;
}

function applyOperator(value: unknown, operator: string, operand: unknown): boolean {
  if (operator === 'in') return (operand as unknown[]).includes(value);
  if (operator === 'notIn') return !(operand as unknown[]).includes(value);
  if (operator === 'not') return comparable(value) !== comparable(operand);
  if (operator === 'some' || operator === 'none') {
    const found = (value as FakeRow[]).some((item) => fakeMatches(item, operand as FakeRow));
    return operator === 'some' ? found : !found;
  }
  if (value === null || value === undefined) return false;
  const order = ordered(value, operand);
  if (operator === 'lt') return order < 0;
  if (operator === 'lte') return order <= 0;
  return operator === 'gt' ? order > 0 : order >= 0;
}

function read(row: FakeRow, key: string): unknown {
  return Reflect.get(row, key) as unknown;
}

/** Prisma's `contains` (optionally `mode: 'insensitive'`) on a possibly-null string field. */
function matchesContains(actual: unknown, expected: FakeRow): boolean {
  // The double hands over the ILIKE pattern, whose wildcards are escaped.
  const target = String(expected['contains']).replaceAll(/\\(.)/g, '$1');
  const text = actual === null || actual === undefined ? '' : String(actual);
  return expected['mode'] === 'insensitive'
    ? text.toLowerCase().includes(target.toLowerCase())
    : text.includes(target);
}

function matchesField(row: FakeRow, key: string, expected: unknown): boolean {
  const actual = read(row, key);
  if (!isPlainObject(expected)) return comparable(actual ?? null) === comparable(expected);
  if ('contains' in expected) return matchesContains(actual, expected);
  const keys = Object.keys(expected);
  if (keys.length > 0 && keys.every((name) => OPERATORS.has(name))) {
    return keys.every((name) => applyOperator(actual, name, read(expected, name)));
  }
  // A compound unique key (`userId_idempotencyKey`) filters the row itself.
  if (!(key in row) && key.includes('_')) return fakeMatches(row, expected);
  if (!isPlainObject(actual)) throw new Error(`fake prisma: unsupported filter on ${key}`);
  return fakeMatches(actual, expected);
}

export function fakeMatches(row: FakeRow, where: FakeRow = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) return true;
    if (key === 'OR') return (expected as FakeRow[]).some((part) => fakeMatches(row, part));
    if (key === 'AND') return (expected as FakeRow[]).every((part) => fakeMatches(row, part));
    if (key === 'NOT') return !fakeMatches(row, expected as FakeRow);
    return matchesField(row, key, expected);
  });
}

export class FakeTable {
  readonly rows: FakeRow[] = [];
  private sequence = 0;

  constructor(
    private readonly name: string,
    private readonly defaults: () => FakeRow = () => ({}),
  ) {}

  add(row: FakeRow): FakeRow {
    this.sequence += 1;
    const stored = {
      id: `${this.name}${String(this.sequence)}`,
      createdAt: new Date(),
      ...this.defaults(),
      ...row,
    };
    this.rows.push(stored);
    return stored;
  }

  findMany = async (args: Args = {}): Promise<FakeRow[]> => {
    const found = this.rows.filter((row) => fakeMatches(row, args.where));
    const orders = [args.orderBy ?? []].flat();
    found.sort((left, right) => {
      for (const order of orders) {
        for (const [field, direction] of Object.entries(order)) {
          const result = ordered(read(left, field), read(right, field));
          if (result !== 0) return direction === 'desc' ? -result : result;
        }
      }
      return 0;
    });
    return found.slice(0, args.take ?? found.length);
  };

  findFirst = async (args: Args = {}): Promise<FakeRow | null> =>
    (await this.findMany(args))[0] ?? null;

  findUnique = (args: Args): Promise<FakeRow | null> => this.findFirst(args);

  findUniqueOrThrow = async (args: Args): Promise<FakeRow> => {
    const row = await this.findFirst(args);
    if (row === null) throw new Error('fake prisma: no row');
    return row;
  };

  count = async (args: Args = {}): Promise<number> => (await this.findMany(args)).length;

  create = async (args: Args): Promise<FakeRow> => this.add({ ...args.data });

  createMany = async (args: { data?: FakeRow | FakeRow[] }): Promise<{ count: number }> => {
    const rows = [args.data ?? []].flat();
    for (const data of rows) this.add({ ...data });
    return { count: rows.length };
  };

  update = async (args: Args): Promise<FakeRow> => {
    const row = await this.findUniqueOrThrow(args);
    this.assign(row, args.data ?? {});
    return row;
  };

  updateMany = async (args: Args): Promise<{ count: number }> => {
    const found = await this.findMany({ where: args.where });
    for (const row of found) this.assign(row, args.data ?? {});
    return { count: found.length };
  };

  upsert = async (args: Args): Promise<FakeRow> =>
    (await this.findFirst({ where: args.where })) ?? this.add({ ...args.create });

  delete = async (args: Args): Promise<FakeRow> => {
    const row = await this.findUniqueOrThrow(args);
    this.rows.splice(this.rows.indexOf(row), 1);
    return row;
  };

  deleteMany = async (args: Args = {}): Promise<{ count: number }> => {
    const found = await this.findMany({ where: args.where });
    for (const row of found) this.rows.splice(this.rows.indexOf(row), 1);
    return { count: found.length };
  };

  aggregate = async (args: Args): Promise<FakeRow> => {
    const found = await this.findMany({ where: args.where });
    const sums = Object.keys(args._sum ?? {}).map((field) => [
      field,
      found.reduce((total, row) => total + BigInt((read(row, field) ?? 0) as bigint), 0n),
    ]);
    const maxima = Object.keys(args._max ?? {}).map((field) => [
      field,
      found.length === 0 ? null : Math.max(...found.map((row) => read(row, field) as number)),
    ]);
    return { _sum: Object.fromEntries(sums), _max: Object.fromEntries(maxima) };
  };

  private assign(row: FakeRow, data: FakeRow): void {
    for (const [key, value] of Object.entries(data)) {
      if (isPlainObject(value) && 'increment' in value) {
        Reflect.set(row, key, (read(row, key) as number) + (value['increment'] as number));
      } else if (value !== undefined) {
        Reflect.set(row, key, value);
      }
    }
  }
}
