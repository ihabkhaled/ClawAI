// In-memory handlers behind `prismaDouble` for the calls the role writers make, with real rollback: a transaction
// that throws leaves no row changed. Only what those calls use is implemented.

export type FakeUser = {
  id: string;
  email: string;
  username: string;
  role: string;
  roleId: string | null;
  isSuperAdmin: boolean;
  status: string;
  [column: string]: unknown;
};

export type FakeRole = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isAssignable: boolean;
  offeredPermissions: string[];
  permissions: string[];
};

export type FakeSession = {
  id: string;
  userId: string;
  revokedAt: Date | null;
  terminationReason: string | null;
  terminatedByUserId: string | null;
};

/** The nullable columns the admin view reads; a real row has them as null, never missing. */
export const NULL_USER_COLUMNS = {
  lastSeenAt: null,
  bannedAt: null,
  bannedUntil: null,
  banReason: null,
  bannedByUserId: null,
};

/** A role row as the Prisma include returns it. */
export type FakeRoleView = Omit<FakeRole, 'permissions'> & {
  permissions: { permission: string }[];
  createdAt: Date;
  updatedAt: Date;
};

type Tables = { users: FakeUser[]; roles: FakeRole[]; sessions: FakeSession[] };
type Where = Record<string, unknown>;
type Args = { where: Where; data?: Record<string, unknown> };

const matches = (row: object, where: Where): boolean => {
  const columns = new Map<string, unknown>(Object.entries(row));
  return Object.entries(where).every(([key, value]) => columns.get(key) === value);
};

export class FakeRbacDb {
  tables: Tables;
  /** Row locks taken, as "table:id", in order. */
  readonly locks: string[] = [];
  /** Set to make the next session closure fail, to prove the role write rolls back with it. */
  failSessionWrite = false;
  private sequence = 0;

  constructor(seed: Partial<Tables>) {
    this.tables = { users: [], roles: [], sessions: [], ...structuredClone(seed) };
  }

  async $transaction<T>(work: (tx: FakeRbacDb) => Promise<T>): Promise<T> {
    const snapshot = structuredClone(this.tables);
    try {
      return await work(this);
    } catch (error) {
      this.tables = snapshot;
      throw error;
    }
  }

  async $queryRaw(strings: TemplateStringsArray, id: string): Promise<unknown[]> {
    const table = strings.join('?').includes('"users"') ? 'users' : 'roles';
    this.locks.push(`${table}:${id}`);
    return [];
  }

  readonly user = {
    findUnique: async ({ where }: Args): Promise<FakeUser | null> => this.copyUser(where),
    update: async ({ where, data }: Args): Promise<FakeUser> => {
      const row = this.tables.users.find((user) => matches(user, where));
      if (!row) throw new Error('no such user');
      Object.assign(
        row,
        Object.fromEntries(Object.entries(data ?? {}).filter(([, value]) => value !== undefined)),
      );
      return { ...row };
    },
    create: async ({ data }: { data: Record<string, unknown> }): Promise<FakeUser> => {
      const row = {
        ...NULL_USER_COLUMNS,
        id: this.nextId('user'),
        isSuperAdmin: false,
        ...data,
      } as unknown as FakeUser;
      this.tables.users.push(row);
      return { ...row };
    },
    count: async ({ where }: Args): Promise<number> =>
      this.tables.users.filter((user) => matches(user, where)).length,
  };

  readonly role = {
    findUnique: async ({ where }: Args) => this.roleView(where),
    findFirst: async ({ where }: Args) => this.roleView(where),
    findUniqueOrThrow: async ({ where }: Args) => {
      const view = this.roleView(where);
      if (!view) throw new Error('no such role');
      return view;
    },
    update: async ({ where, data }: Args) => {
      const row = this.tables.roles.find((role) => matches(role, where));
      if (!row) throw new Error('no such role');
      Object.assign(row, data);
      return this.roleView(where);
    },
    delete: async ({ where }: Args) => {
      const removed = this.roleView(where);
      this.tables.roles = this.tables.roles.filter((role) => !matches(role, where));
      return removed;
    },
  };

  readonly rolePermission = {
    findMany: async ({ where }: { where: { roleId: string } }) =>
      this.roleById(where.roleId).permissions.map((permission) => ({ permission })),
    createMany: async ({ data }: { data: { roleId: string; permission: string }[] }) => {
      for (const grant of data) {
        const role = this.roleById(grant.roleId);
        if (!role.permissions.includes(grant.permission)) role.permissions.push(grant.permission);
      }
    },
    deleteMany: async ({ where }: { where: { roleId: string; permission?: { in: string[] } } }) => {
      const role = this.roleById(where.roleId);
      const doomed = where.permission?.in;
      role.permissions = doomed ? role.permissions.filter((p) => !doomed.includes(p)) : [];
    },
  };

  readonly session = {
    findMany: async ({ where }: Args) =>
      this.tables.sessions.filter((row) => matches(row, where)).map((row) => ({ id: row.id })),
    updateMany: async ({ where, data }: Args) => {
      const rows = this.tables.sessions.filter((row) => matches(row, where));
      for (const row of rows) Object.assign(row, data);
      return { count: rows.length };
    },
    updateManyAndReturn: async ({ where, data }: Args) => {
      if (this.failSessionWrite) throw new Error('session write failed');
      const rows = this.tables.sessions.filter((row) => matches(row, where));
      for (const row of rows) Object.assign(row, data);
      return rows.map((row) => ({ id: row.id }));
    },
  };

  userRow(id: string): FakeUser {
    const row = this.tables.users.find((user) => user.id === id);
    if (!row) throw new Error(`no user ${id}`);
    return row;
  }

  roleById(id: string): FakeRole {
    const row = this.tables.roles.find((role) => role.id === id);
    if (!row) throw new Error(`no role ${id}`);
    return row;
  }

  openSessionIds(userId: string): string[] {
    return this.tables.sessions
      .filter((row) => row.userId === userId && row.revokedAt === null)
      .map((row) => row.id);
  }

  private copyUser(where: Where): FakeUser | null {
    const row = this.tables.users.find((user) => matches(user, where));
    return row ? { ...row } : null;
  }

  private roleView(where: Where): FakeRoleView | null {
    const row = this.tables.roles.find((role) => matches(role, where));
    return row
      ? {
          ...row,
          offeredPermissions: [...row.offeredPermissions],
          permissions: row.permissions.map((permission) => ({ permission })),
          createdAt: new Date(0),
          updatedAt: new Date(0),
        }
      : null;
  }

  private nextId(prefix: string): string {
    this.sequence += 1;
    return `${prefix}-new-${String(this.sequence)}`;
  }
}
