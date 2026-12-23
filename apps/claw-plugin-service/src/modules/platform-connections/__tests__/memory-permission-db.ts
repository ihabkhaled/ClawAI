type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

/** Does one row satisfy a Prisma-style `where` made of equals, `in` lists and `not`? */
function matches(row: Row, where: Where): boolean {
  const values = new Map(Object.entries(row));
  return Object.entries(where).every(([key, wanted]) => {
    const actual = values.get(key);
    if (wanted !== null && typeof wanted === 'object' && !(wanted instanceof Date)) {
      const rule = wanted as { in?: unknown[]; not?: unknown };
      if (rule.in !== undefined) return rule.in.includes(actual);
      if ('not' in rule) return actual !== rule.not;
    }
    return actual === wanted;
  });
}

class Table {
  readonly rows: Row[] = [];

  deleteMany = vi.fn(async (args: { where: Where }) => {
    const keep = this.rows.filter((row) => !matches(row, args.where));
    const count = this.rows.length - keep.length;
    this.rows.splice(0, this.rows.length, ...keep);
    return { count };
  });

  create = vi.fn(async (args: { data: Row }) => {
    this.rows.push({ ...args.data });
    return args.data;
  });

  createMany = vi.fn(async (args: { data: Row[] }) => {
    for (const data of args.data) this.rows.push({ ...data });
    return { count: args.data.length };
  });

  findMany = vi.fn(async (args: { where?: Where } = {}) =>
    this.rows.filter((row) => matches(row, args.where ?? {})),
  );
}

/**
 * The few tables the permission and consent code touches, in memory, with the same where-rules as the
 * database. It lets the real repositories, service and target resolver run end to end in a spec.
 */
export class MemoryPermissionDb {
  readonly installId = 'install-1';
  readonly userId = 'user-me';
  readonly pluginToolPermission = new Table();
  readonly pluginToolConsent = new Table();
  readonly pluginChatConsent = new Table();
  readonly pluginInstallTool = new Table();

  readonly pluginOAuthAppSlug = { findMany: vi.fn(async () => []) };

  readonly pluginInstall = {
    findMany: vi.fn(async () => [await this.pluginInstall.findFirst()]),
    findFirst: vi.fn(async () => ({
      id: this.installId,
      pluginId: 'entry-1',
      plugin: { slug: 'vendor' },
      credential: { id: 'credential-1' },
      consents: this.pluginToolConsent.rows.map((row) => ({
        toolName: row['toolName'],
        level: row['level'],
        confirmedDestructive: row['confirmedDestructive'] ?? false,
      })),
      permissions: this.pluginToolPermission.rows.map((row) => ({
        toolName: row['toolName'] ?? null,
        risk: row['risk'] ?? null,
        permission: row['permission'],
        grantedRisk: row['grantedRisk'] ?? null,
      })),
      installTools: [],
    })),
  };

  $transaction = async <T>(work: (tx: MemoryPermissionDb) => Promise<T>): Promise<T> => work(this);

  /** What the invoke path reads for this install: the same rows, as the target repository would map them. */
  permissionRules(): Array<{
    toolName: string | null;
    risk: string | null;
    permission: string;
    grantedRisk: string | null;
  }> {
    return this.pluginToolPermission.rows.map((row) => ({
      toolName: (row['toolName'] as string | null | undefined) ?? null,
      risk: (row['risk'] as string | null | undefined) ?? null,
      permission: row['permission'] as string,
      grantedRisk: (row['grantedRisk'] as string | null | undefined) ?? null,
    }));
  }

  consentRules(): Array<{ toolName: string; level: string }> {
    return this.pluginToolConsent.rows.map((row) => ({
      toolName: row['toolName'] as string,
      level: row['level'] as string,
    }));
  }
}
