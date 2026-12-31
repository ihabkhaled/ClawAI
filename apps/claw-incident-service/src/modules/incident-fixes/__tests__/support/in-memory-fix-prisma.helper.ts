/** Just enough of Prisma for the fix request queries, with the database's one-CLAIMED-row rule. */
export type FakeRow = Record<string, unknown>;
export type FixPrismaDouble = {
  prisma: object;
  requests: FakeRow[];
  incidents: FakeRow[];
  events: FakeRow[];
  audit: FakeRow[];
  spend: FakeRow[];
};

function matches(row: FakeRow, where: FakeRow): boolean {
  return Object.entries(where).every(([field, rule]) => {
    const value = Reflect.get(row, field);
    if (field === 'fixRequest') return value === null;
    if (rule === null || typeof rule !== 'object' || rule instanceof Date) return value === rule;
    const tests = rule as {
      in?: unknown[];
      not?: unknown;
      gt?: Date;
      gte?: number;
      lte?: Date | number;
    };
    if (tests.in !== undefined) return tests.in.includes(value);
    if (tests.not !== undefined) return value !== tests.not;
    if (tests.gt !== undefined) return (value as Date) > tests.gt;
    if (tests.gte !== undefined) return (value as number) >= tests.gte;
    if (tests.lte !== undefined) return (value as number) <= Number(tests.lte);
    throw new Error(`unsupported filter on ${field}`);
  });
}

function apply(row: FakeRow, data: FakeRow): void {
  for (const [field, value] of Object.entries(data)) {
    const step = (value as { increment?: number } | null)?.increment;
    Reflect.set(
      row,
      field,
      step === undefined ? value : (Reflect.get(row, field) as number) + step,
    );
  }
}

export function createFixPrisma(): FixPrismaDouble {
  const requests: FakeRow[] = [];
  const incidents: FakeRow[] = [];
  const events: FakeRow[] = [];
  const audit: FakeRow[] = [];
  const spend: FakeRow[] = [];

  const fixRequest = {
    updateMany: async ({ where, data }: { where: FakeRow; data: FakeRow }) => {
      const found = requests.filter((row) => matches(row, where));
      if (data['state'] === 'CLAIMED' && requests.some((row) => row['state'] === 'CLAIMED')) {
        throw Object.assign(new Error('unique'), { sqlState: '23505' });
      }
      for (const row of found) apply(row, data);
      return { count: found.length };
    },
    count: async ({ where }: { where: FakeRow }) =>
      requests.filter((row) => matches(row, where)).length,
    createMany: async ({ data }: { data: { incidentId: string }[] }) => {
      for (const { incidentId } of data) {
        if (requests.some((row) => row['incidentId'] === incidentId)) continue;
        requests.push({
          id: `cfix${String(requests.length + 1).padStart(21, '0')}`,
          incidentId,
          state: 'PROPOSED',
          attempts: 0,
          runnerId: null,
          claimTokenHash: null,
          claimExpiresAt: null,
          summary: null,
          summaryFlagged: false,
          changedFiles: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        const incident = incidents.find((row) => row['id'] === incidentId);
        if (incident !== undefined) incident['fixRequest'] = incidentId;
      }
    },
    findUnique: async ({ where }: { where: FakeRow }) =>
      requests.find((row) => matches(row, where)) ?? null,
    // With a filter: the waiting queue, oldest first. Without: the reviewer's page, newest first.
    findMany: async ({ where = {}, take }: { where?: FakeRow; take?: number }) =>
      where['state'] === undefined
        ? [...requests].reverse()
        : requests.filter((row) => matches(row, where)).slice(0, take),
  };
  const fixSpend = {
    createMany: async ({ data }: { data: { day: string }[] }) => {
      for (const { day } of data) {
        if (!spend.some((row) => row['day'] === day)) spend.push({ day, reservedCents: 0 });
      }
    },
    updateMany: async ({ where, data }: { where: FakeRow; data: FakeRow }) => {
      const found = spend.filter((row) => matches(row, where));
      for (const row of found) apply(row, data);
      return { count: found.length };
    },
  };
  const prisma = {
    fixRequest,
    fixSpend,
    incident: {
      findMany: async ({ where, take }: { where: FakeRow; take: number }) =>
        incidents.filter((row) => matches(row, where)).slice(0, take),
      findUnique: async ({ where }: { where: FakeRow }) =>
        incidents.find((row) => matches(row, where)) ?? null,
    },
    incidentEvent: {
      findMany: async (query: {
        where: FakeRow;
        select: FakeRow;
        distinct: string[];
        take?: number;
      }) => {
        const seen = new Map<string, FakeRow>();
        for (const row of events.filter((event) => matches(event, query.where))) {
          const key = JSON.stringify(query.distinct.map((field) => Reflect.get(row, field)));
          const fields = Object.keys(query.select).map((field) => [field, Reflect.get(row, field)]);
          if (!seen.has(key)) seen.set(key, Object.fromEntries(fields) as FakeRow);
        }
        return [...seen.values()].slice(0, query.take);
      },
    },
    incidentAudit: {
      create: async ({ data }: { data: FakeRow }) => {
        audit.push(data);
        return { id: String(audit.length) };
      },
    },
    // Rolls back on a throw, as the database does: a claim that loses must not keep reserved money.
    $transaction: async <T>(work: (client: unknown) => Promise<T>): Promise<T> => {
      const before = spend.map((row) => ({ ...row }));
      try {
        return await work(prisma);
      } catch (error) {
        spend.splice(0, spend.length, ...before);
        throw error;
      }
    },
  };
  return { prisma, requests, incidents, events, audit, spend };
}

export function fakeIncident(id: string, changes: FakeRow = {}): FakeRow {
  return {
    id,
    fingerprint: `print-${id}`,
    component: 'edit_file',
    version: '1.0.0',
    state: 'GROUPED',
    severity: 'MEDIUM',
    count: 9,
    fixRequest: null,
    ...changes,
  };
}

export function fakeReport(incidentId: string, userId: string, message: string): FakeRow {
  return {
    incidentId,
    userId,
    trustStatus: 'VALIDATED',
    errorCode: 'EDIT_FAILED',
    toolName: 'edit_file',
    operationClass: 'WRITE',
    stackFingerprint: null,
    sanitizedMessage: message,
    logTail: null,
  };
}
