import { OrganizationRole } from '../../../../generated/prisma';
import { OrganizationHandoverRepository } from '../organization-handover.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

type Member = {
  id: string;
  organizationId: string;
  userId: string;
  role: OrganizationRole;
  createdAt: number;
};
type State = {
  organizations: Array<{ id: string }>;
  members: Member[];
  accessPolicies: Array<{ id: string; orgId: string }>;
  devices: Array<{ id: string; orgId: string | null }>;
};
type Where = Record<string, unknown>;
type Clause = Record<string, 'asc' | 'desc'>;
type Order = Clause | Clause[];

const { OWNER, ADMIN, MEMBER } = OrganizationRole;

function matches(row: Record<string, unknown>, where: Where): boolean {
  return Object.entries(where).every(([key, wanted]) => {
    const negated = typeof wanted === 'object' && wanted !== null && 'not' in wanted;
    return negated ? row[key] !== (wanted as { not: unknown }).not : row[key] === wanted;
  });
}

function sorted<Row extends Record<string, unknown>>(rows: Row[], order: Order = []): Row[] {
  const clauses = [order].flat();
  return [...rows].sort((a, b) => {
    for (const clause of clauses) {
      const [field, direction] = Object.entries(clause)[0] as [string, 'asc' | 'desc'];
      const left = a[field] as number | string;
      const right = b[field] as number | string;
      if (left === right) continue;
      return (left < right ? -1 : 1) * (direction === 'asc' ? 1 : -1);
    }
    return 0;
  });
}

/**
 * An in-memory stand-in for the database that behaves like Postgres where it matters here: a
 * transaction works on a private copy that becomes visible only when it commits (a throw discards
 * it), `SELECT ... FOR UPDATE` on an organization makes the next transaction on it wait, and every
 * call yields so two callers really interleave when nothing serialises them.
 */
function createFakeDatabase(seed: State) {
  let committed: State = structuredClone(seed);
  const commits: State[] = [];
  const transactions: Array<ReturnType<typeof client>> = [];
  const queue: Array<() => void> = [];
  let held = false;

  const acquire = async (): Promise<void> => {
    if (held) {
      await new Promise<void>((resolve) => queue.push(resolve));
      return;
    }
    held = true;
  };
  // The lock is handed straight to the next waiter, so nobody can slip in between.
  const release = (): void => {
    const next = queue.shift();
    if (next) next();
    else held = false;
  };
  const yieldTurn = async (): Promise<void> => {
    await Promise.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
  };

  const client = (state: () => State) => ({
    $queryRaw: vi.fn(async (_strings: TemplateStringsArray, organizationId: string) => {
      await yieldTurn();
      return state().organizations.filter((org) => org.id === organizationId);
    }),
    organizationMember: {
      findMany: vi.fn(
        async (args: { where: Where; select?: unknown; orderBy?: Order; take?: number }) => {
          await yieldTurn();
          return sorted(
            state().members.filter((row) => matches(row, args.where)),
            args.orderBy,
          ).slice(0, args.take);
        },
      ),
      findUnique: vi.fn(async (args: { where: { organizationId: string; userId: string } }) => {
        await yieldTurn();
        const key = args.where;
        return (
          state().members.find(
            (row) => row.organizationId === key.organizationId && row.userId === key.userId,
          ) ?? null
        );
      }),
      findFirst: vi.fn(async (args: { where: Where; orderBy?: Order }) => {
        await yieldTurn();
        return (
          sorted(
            state().members.filter((row) => matches(row, args.where)),
            args.orderBy,
          )[0] ?? null
        );
      }),
      updateMany: vi.fn(async (args: { where: Where; data: Partial<Member> }) => {
        await yieldTurn();
        const hits = state().members.filter((row) => matches(row, args.where));
        for (const hit of hits) Object.assign(hit, args.data);
        return { count: hits.length };
      }),
      deleteMany: vi.fn(async (args: { where: Where }) => {
        await yieldTurn();
        const before = state().members.length;
        state().members = state().members.filter((row) => !matches(row, args.where));
        return { count: before - state().members.length };
      }),
    },
    accessPolicy: {
      deleteMany: vi.fn(async (args: { where: Where }) => {
        await yieldTurn();
        const before = state().accessPolicies.length;
        state().accessPolicies = state().accessPolicies.filter((row) => !matches(row, args.where));
        return { count: before - state().accessPolicies.length };
      }),
    },
    device: {
      updateMany: vi.fn(async (args: { where: Where; data: { orgId: null } }) => {
        await yieldTurn();
        const hits = state().devices.filter((device) => matches(device, args.where));
        for (const device of hits) device.orgId = args.data.orgId;
        return { count: hits.length };
      }),
    },
    organization: {
      deleteMany: vi.fn(async (args: { where: { id: string } }) => {
        await yieldTurn();
        const gone = state().organizations.filter((org) => org.id === args.where.id);
        state().organizations = state().organizations.filter((org) => org.id !== args.where.id);
        state().members = state().members.filter((row) => row.organizationId !== args.where.id);
        return { count: gone.length };
      }),
    },
  });

  const prisma = {
    ...client(() => committed),
    $transaction: vi.fn(async (work: (transaction: unknown) => Promise<unknown>) => {
      let working: State = committed;
      let acquired = false;
      const transaction = client(() => working);
      transactions.push(transaction);
      const lockedRead = transaction.$queryRaw.getMockImplementation();
      // The first statement of a departure is the row lock: wait for it, then see what the others committed.
      transaction.$queryRaw.mockImplementation(async (...args: [TemplateStringsArray, string]) => {
        await acquire();
        acquired = true;
        working = structuredClone(committed);
        return lockedRead?.(...args) ?? [];
      });
      try {
        const result = await work(transaction);
        committed = working;
        commits.push(structuredClone(committed));
        return result;
      } finally {
        if (acquired) release();
      }
    }),
  };

  return { prisma, commits, transactions, state: (): State => committed };
}

function seat(
  id: string,
  userId: string,
  role: OrganizationRole,
  createdAt: number,
  organizationId = 'org-1',
): Member {
  return { id, organizationId, userId, role, createdAt };
}

function seeded(members: Member[], extra: Partial<State> = {}): State {
  const organizations = [...new Set(members.map((row) => row.organizationId))].map((id) => ({
    id,
  }));
  return { organizations, members, accessPolicies: [], devices: [], ...extra };
}

function build(seed: State) {
  const database = createFakeDatabase(seed);
  return {
    ...database,
    repository: new OrganizationHandoverRepository(prismaDouble(database.prisma)),
  };
}

const rolesOf = (state: State, organizationId = 'org-1'): Record<string, OrganizationRole> =>
  Object.fromEntries(
    state.members
      .filter((row) => row.organizationId === organizationId)
      .map((row) => [row.userId, row.role]),
  );

const ownersOf = (state: State, organizationId = 'org-1'): number =>
  state.members.filter((row) => row.organizationId === organizationId && row.role === OWNER).length;

describe('Agent OrganizationHandoverRepository', () => {
  it('promotes the longest-standing ADMIN when the only OWNER leaves, over an older MEMBER', async () => {
    const { repository, state } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'old-member', MEMBER, 2),
        seat('m3', 'late-admin', ADMIN, 9),
        seat('m4', 'later-admin', ADMIN, 10),
      ]),
    );

    await expect(repository.leave('org-1', 'owner')).resolves.toEqual({
      outcome: 'promoted',
      policies: 0,
    });

    expect(rolesOf(state())).toEqual({
      'old-member': MEMBER,
      'late-admin': OWNER,
      'later-admin': ADMIN,
    });
  });

  it('promotes the longest-standing MEMBER when there is no admin', async () => {
    const { repository, state } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m3', 'newer', MEMBER, 8),
        seat('m2', 'older', MEMBER, 5),
      ]),
    );

    await repository.leave('org-1', 'owner');

    expect(rolesOf(state())).toEqual({ older: OWNER, newer: MEMBER });
  });

  it('breaks a tie on createdAt by the membership id, the same on every replica', async () => {
    const rows = [
      seat('m1', 'owner', OWNER, 1),
      seat('b-id', 'second', ADMIN, 5),
      seat('a-id', 'first', ADMIN, 5),
    ];
    const one = build(seeded(rows));
    const other = build(seeded([...rows].reverse()));

    await one.repository.leave('org-1', 'owner');
    await other.repository.leave('org-1', 'owner');

    expect(rolesOf(one.state())).toEqual({ first: OWNER, second: ADMIN });
    expect(rolesOf(other.state())).toEqual({ first: OWNER, second: ADMIN });
  });

  it('promotes nobody when another OWNER stays, and only removes the leaving one', async () => {
    const { repository, state } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'co-owner', OWNER, 2),
        seat('m3', 'admin', ADMIN, 3),
      ]),
    );

    await expect(repository.leave('org-1', 'owner')).resolves.toEqual({
      outcome: 'left',
      policies: 0,
    });

    expect(rolesOf(state())).toEqual({ 'co-owner': OWNER, admin: ADMIN });
  });

  it('only removes an admin or member who leaves, never promoting anyone', async () => {
    const { repository, state } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'admin', ADMIN, 2),
        seat('m3', 'plain', MEMBER, 3),
      ]),
    );

    await repository.leave('org-1', 'admin');
    await repository.leave('org-1', 'plain');

    expect(rolesOf(state())).toEqual({ owner: OWNER });
  });

  it('deletes an organization the owner was alone in, with its policies and device references', async () => {
    const { repository, state } = build(
      seeded([seat('m1', 'owner', OWNER, 1), seat('m9', 'someone-else', OWNER, 1, 'org-2')], {
        accessPolicies: [
          { id: 'p1', orgId: 'org-1' },
          { id: 'p2', orgId: 'org-1' },
          { id: 'p3', orgId: 'org-2' },
        ],
        devices: [
          { id: 'd1', orgId: 'org-1' },
          { id: 'd2', orgId: 'org-2' },
        ],
      }),
    );

    await expect(repository.leave('org-1', 'owner')).resolves.toEqual({
      outcome: 'deleted',
      policies: 2,
    });

    expect(state().organizations).toEqual([{ id: 'org-2' }]);
    expect(state().members.map((row) => row.id)).toEqual(['m9']);
    expect(state().accessPolicies).toEqual([{ id: 'p3', orgId: 'org-2' }]);
    expect(state().devices).toEqual([
      { id: 'd1', orgId: null },
      { id: 'd2', orgId: 'org-2' },
    ]);
  });

  it('deletes the organization when the last member is a plain member too', async () => {
    const { repository, state } = build(seeded([seat('m1', 'lonely', MEMBER, 1)]));

    await expect(repository.leave('org-1', 'lonely')).resolves.toMatchObject({
      outcome: 'deleted',
    });

    expect(state().organizations).toEqual([]);
  });

  it('handles every organization of a user who owns several, each by its own rule', async () => {
    const { repository, state } = build(
      seeded([
        seat('a1', 'owner', OWNER, 1, 'org-admin'),
        seat('a2', 'adm', ADMIN, 2, 'org-admin'),
        seat('b1', 'owner', OWNER, 1, 'org-member'),
        seat('b2', 'mem', MEMBER, 2, 'org-member'),
        seat('c1', 'owner', OWNER, 1, 'org-alone'),
        seat('d1', 'owner', MEMBER, 1, 'org-joined'),
        seat('d2', 'boss', OWNER, 2, 'org-joined'),
        seat('e1', 'other', OWNER, 1, 'org-unrelated'),
      ]),
    );

    const outcomes: string[] = [];
    for (const id of await repository.takeOrganizationIds('owner')) {
      outcomes.push((await repository.leave(id, 'owner')).outcome);
    }

    expect(outcomes.sort()).toEqual(['deleted', 'left', 'promoted', 'promoted']);
    expect(rolesOf(state(), 'org-admin')).toEqual({ adm: OWNER });
    expect(rolesOf(state(), 'org-member')).toEqual({ mem: OWNER });
    expect(rolesOf(state(), 'org-joined')).toEqual({ boss: OWNER });
    expect(rolesOf(state(), 'org-unrelated')).toEqual({ other: OWNER });
    expect(state().organizations.map((org) => org.id)).not.toContain('org-alone');
    await expect(repository.takeOrganizationIds('owner')).resolves.toEqual([]);
  });

  it('looks up only the leaving user memberships, in a bounded batch', async () => {
    const { repository, prisma } = build(
      seeded([seat('m1', 'owner', OWNER, 1), seat('m2', 'other', OWNER, 1, 'org-2')]),
    );

    await expect(repository.takeOrganizationIds('owner')).resolves.toEqual(['org-1']);
    expect(prisma.organizationMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'owner' }, take: 500 }),
    );
  });

  it('a repeated event (rounds 1 and 2, broker retries) promotes nobody and does not fail', async () => {
    const { repository, state, commits } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'admin', ADMIN, 2),
        seat('m3', 'plain', MEMBER, 3),
      ]),
    );

    const first = await repository.leave('org-1', 'owner');
    const second = await repository.leave('org-1', 'owner');
    const third = await repository.leave('org-1', 'owner');

    expect([first.outcome, second.outcome, third.outcome]).toEqual([
      'promoted',
      'absent',
      'absent',
    ]);
    expect(rolesOf(state())).toEqual({ admin: OWNER, plain: MEMBER });
    expect(commits).toHaveLength(3);
  });

  it('a repeat for an organization that is already gone is a quiet no-op', async () => {
    const { repository } = build(seeded([seat('m1', 'owner', OWNER, 1)]));

    await repository.leave('org-1', 'owner');

    await expect(repository.leave('org-1', 'owner')).resolves.toEqual({
      outcome: 'absent',
      policies: 0,
    });
  });

  it('two deliveries of one event at once promote exactly one person', async () => {
    const { repository, state } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'first', ADMIN, 2),
        seat('m3', 'second', ADMIN, 3),
      ]),
    );

    const outcomes = await Promise.all([
      repository.leave('org-1', 'owner'),
      repository.leave('org-1', 'owner'),
    ]);

    expect(outcomes.map((row) => row.outcome).sort()).toEqual(['absent', 'promoted']);
    expect(rolesOf(state())).toEqual({ first: OWNER, second: ADMIN });
  });

  it('the owner and the next in line deleted together still leave the organization with one OWNER', async () => {
    const { repository, state, commits } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'next', ADMIN, 2),
        seat('m3', 'survivor', MEMBER, 3),
      ]),
    );

    await Promise.all([repository.leave('org-1', 'owner'), repository.leave('org-1', 'next')]);

    expect(rolesOf(state())).toEqual({ survivor: OWNER });
    for (const visible of commits) expect(ownersOf(visible)).toBeGreaterThanOrEqual(1);
  });

  it('shows no organization without an OWNER at any committed moment', async () => {
    const { repository, commits } = build(
      seeded([
        seat('m1', 'owner', OWNER, 1),
        seat('m2', 'a', ADMIN, 2),
        seat('m3', 'b', ADMIN, 3),
        seat('m4', 'c', MEMBER, 4),
      ]),
    );

    await Promise.all([
      repository.leave('org-1', 'owner'),
      repository.leave('org-1', 'a'),
      repository.leave('org-1', 'b'),
    ]);

    expect(commits.length).toBe(3);
    for (const visible of commits) expect(ownersOf(visible)).toBe(1);
  });

  it('takes the organization row lock as the first statement of every departure', async () => {
    const { repository, transactions } = build(
      seeded([seat('m1', 'owner', OWNER, 1), seat('m2', 'a', ADMIN, 2)]),
    );

    await repository.leave('org-1', 'owner');

    const [strings, organizationId] = transactions[0]?.$queryRaw.mock.calls[0] ?? [];
    expect(strings?.join('?')).toContain('FROM "organizations" WHERE "id" = ? FOR UPDATE');
    expect(organizationId).toBe('org-1');
    expect(
      transactions[0]?.organizationMember.findUnique.mock.invocationCallOrder[0],
    ).toBeGreaterThan(transactions[0]?.$queryRaw.mock.invocationCallOrder[0] ?? Infinity);
  });

  it('refuses a departure it cannot hand over and writes nothing, so the broker retries', async () => {
    const { repository, prisma, state, commits } = build(
      seeded([seat('m1', 'owner', OWNER, 1), seat('m2', 'next', ADMIN, 2)]),
    );
    const original = prisma.$transaction.getMockImplementation();
    prisma.$transaction.mockImplementation(
      async (work: (transaction: unknown) => Promise<unknown>) =>
        original?.(async (transaction: unknown) => {
          (
            transaction as { organizationMember: { updateMany: ReturnType<typeof vi.fn> } }
          ).organizationMember.updateMany.mockResolvedValue({ count: 0 });
          return work(transaction);
        }),
    );

    await expect(repository.leave('org-1', 'owner')).resolves.toEqual({
      outcome: 'conflict',
      policies: 0,
    });

    expect(rolesOf(state())).toEqual({ owner: OWNER, next: ADMIN });
    expect(commits).toHaveLength(1);
  });
});
