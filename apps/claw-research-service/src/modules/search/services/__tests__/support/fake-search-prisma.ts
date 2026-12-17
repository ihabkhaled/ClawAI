import { randomUUID } from 'node:crypto';

/** A 64-character hex test key: the real crypto utility runs, so a test can prove a key is stored encrypted and copied intact. */
export const TEST_ENCRYPTION_KEY = 'a1'.repeat(32);

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

const matches = (row: Row, where: Where): boolean =>
  Object.entries(where).every(([field, want]) => {
    if (field === 'OR') {
      return (want as Where[]).some((branch) => matches(row, branch));
    }
    const have = new Map(Object.entries(row)).get(field);
    if (want !== null && typeof want === 'object' && 'in' in (want as Row)) {
      return (want as { in: unknown[] }).in.includes(have);
    }
    if (want !== null && typeof want === 'object' && 'not' in (want as Row)) {
      return have !== (want as { not: unknown }).not;
    }
    return have === want;
  });

/** Prisma ignores a field whose value is undefined; so does the fake. */
const defined = (data: Row): Row =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));

const uniqueViolation = (): Error =>
  Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

/** A table that behaves like the few Prisma calls the search module makes, with its unique field enforced. */
class FakeTable {
  readonly rows: Row[] = [];

  constructor(
    private readonly unique: string,
    private readonly defaults: () => Row,
  ) {}

  /** `orderBy` is honoured for the one order the search module uses: priority, then age, then name. */
  findMany = async (args: { where?: Where; orderBy?: unknown } = {}): Promise<Row[]> => {
    const hit = this.rows
      .filter((row) => matches(row, args.where ?? {}))
      .map((row) => ({ ...row }));
    return args.orderBy === undefined
      ? hit
      : hit.sort(
          (a, b) =>
            Number(a['priority'] ?? 0) - Number(b['priority'] ?? 0) ||
            Number(a['sortOrder'] ?? 0) - Number(b['sortOrder'] ?? 0) ||
            String(a['name'] ?? a['label']).localeCompare(String(b['name'] ?? b['label'])),
        );
  };

  findUnique = async ({ where }: { where: Where }): Promise<Row | null> => {
    const found = this.rows.find((row) => matches(row, where));
    return found === undefined ? null : { ...found };
  };

  create = async ({ data }: { data: Row }): Promise<Row> => {
    if (this.rows.some((row) => row[this.unique] === data[this.unique])) {
      throw uniqueViolation();
    }
    const { template, ...rest } = defined(data) as Row & { template?: { connect: { id: string } } };
    const row: Row = {
      ...this.defaults(),
      ...rest,
      ...(template === undefined ? {} : { templateId: template.connect.id }),
    };
    this.rows.push(row);
    return { ...row };
  };

  update = async ({ where, data }: { where: Where; data: Row }): Promise<Row> => {
    const row = this.rows.find((candidate) => matches(candidate, where));
    if (row === undefined) {
      throw new Error('Record not found');
    }
    if (
      typeof data['name'] === 'string' &&
      this.rows.some((other) => other !== row && other['name'] === data['name'])
    ) {
      throw uniqueViolation();
    }
    Object.assign(row, defined(data), { updatedAt: new Date() });
    return { ...row };
  };

  updateMany = async ({ where, data }: { where: Where; data: Row }): Promise<{ count: number }> => {
    const hit = this.rows.filter((row) => matches(row, where));
    for (const row of hit) {
      Object.assign(row, defined(data));
    }
    return { count: hit.length };
  };

  count = async ({ where }: { where?: Where } = {}): Promise<number> =>
    this.rows.filter((row) => matches(row, where ?? {})).length;
}

const providerDefaults = (): Row => {
  const now = new Date();
  return {
    id: randomUUID(),
    description: null,
    encryptedSecret: null,
    secretVersion: 0,
    enabled: true,
    priority: 100,
    status: 'ACTIVE',
    publicConfig: {},
    allowlistDomains: [],
    blocklistDomains: [],
    timeoutMs: 15_000,
    lastValidatedAt: null,
    validationError: null,
    purpose: 'SEARCH',
    templateId: null,
    vendor: null,
    deepResearchOnly: false,
    costMicroUsdPerCall: null,
    creditExhaustedAt: null,
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
};

const templateDefaults = (): Row => {
  const now = new Date();
  return {
    id: randomUUID(),
    description: null,
    purpose: 'SEARCH',
    config: {},
    platform: null,
    deepResearchOnly: false,
    costMicroUsdPerCall: null,
    timeoutMs: 15_000,
    defaultPriority: 100,
    isSystem: false,
    enabled: true,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  };
};

export type FakeSearchPrisma = {
  providers: FakeTable;
  templates: FakeTable;
  runs: FakeTable;
};

/** The in-memory stand-in for the research database that the template, seed and lifecycle tests share. */
export function fakeSearchPrisma(): FakeSearchPrisma {
  const providers = new FakeTable('name', providerDefaults);
  const templates = new FakeTable('slug', templateDefaults);
  const runs = new FakeTable('id', () => ({ id: randomUUID() }));
  return {
    providers,
    templates,
    runs,
    searchProvider: providers,
    searchProviderTemplate: templates,
    searchRun: runs,
    $transaction: async (calls: Array<Promise<unknown>>) => Promise.all(calls),
  } as unknown as FakeSearchPrisma;
}
