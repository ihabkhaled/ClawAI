import { randomUUID } from 'node:crypto';

type ThreadRow = { id: string; userId: string; createdAt: Date };
type MessageRow = { id: string; threadId: string; role: string; createdAt: Date };
type UsageKey = { userId: string; day: string; kind: string };
type UsageRow = UsageKey & { used: number };
type DateFilter = { gte?: Date; gt?: Date };
type MessageWhere = {
  role?: string;
  createdAt?: DateFilter;
  threadId?: string;
  thread?: { userId: string };
};

const matchesDate = (value: Date, filter: DateFilter | undefined): boolean =>
  filter === undefined ||
  ((filter.gte === undefined || value >= filter.gte) &&
    (filter.gt === undefined || value > filter.gt));

export type DailyUsagePrismaFake = {
  chatThread: unknown;
  chatMessage: unknown;
  chatDailyUsage: unknown;
  $transaction: <T>(work: (tx: unknown) => Promise<T>) => Promise<T>;
  rows: { threads: ThreadRow[]; messages: MessageRow[]; usage: UsageRow[] };
};

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * An in-memory Prisma for the two chat repositories. Advisory locks behave like
 * Postgres: held until the transaction ends, so two creates at the limit cannot
 * both read "under it". Reads and writes yield, which lets them try.
 */
export function createDailyUsagePrismaFake(): DailyUsagePrismaFake {
  const threads: ThreadRow[] = [];
  const messages: MessageRow[] = [];
  const usage: UsageRow[] = [];
  const locks = new Map<string, Promise<void>>();

  const removeMessages = (doomed: (row: MessageRow) => boolean): { count: number } => {
    const kept = messages.filter((row) => !doomed(row));
    const count = messages.length - kept.length;
    messages.splice(0, messages.length, ...kept);
    return { count };
  };

  const ownedBy = (threadId: string, userId: string): boolean =>
    threads.some((thread) => thread.id === threadId && thread.userId === userId);

  const countMessages = (where: MessageWhere): number =>
    messages.filter(
      (row) =>
        (where.role === undefined || row.role === where.role) &&
        (where.threadId === undefined || row.threadId === where.threadId) &&
        matchesDate(row.createdAt, where.createdAt) &&
        (where.thread === undefined || ownedBy(row.threadId, where.thread.userId)),
    ).length;

  const findUsage = (key: UsageKey): UsageRow | undefined =>
    usage.find((row) => row.userId === key.userId && row.day === key.day && row.kind === key.kind);

  const chatThread = {
    create: async ({ data }: { data: Partial<ThreadRow> }) => {
      await tick();
      const row = { id: randomUUID(), createdAt: new Date(), ...data } as ThreadRow;
      threads.push(row);
      return row;
    },
    count: async ({ where }: { where: { userId: string; createdAt?: DateFilter } }) => {
      await tick();
      return threads.filter(
        (row) => row.userId === where.userId && matchesDate(row.createdAt, where.createdAt),
      ).length;
    },
    findUnique: async ({ where }: { where: { id: string } }) =>
      threads.find((row) => row.id === where.id) ?? null,
    delete: async ({ where }: { where: { id: string } }) => {
      const [removed] = threads.splice(
        threads.findIndex((row) => row.id === where.id),
        1,
      );
      removeMessages((row) => row.threadId === where.id);
      return removed;
    },
  };

  const chatMessage = {
    create: async ({ data }: { data: Partial<MessageRow> }) => {
      await tick();
      const row = { id: randomUUID(), createdAt: new Date(), ...data } as MessageRow;
      messages.push(row);
      return row;
    },
    createMany: async ({ data }: { data: Partial<MessageRow>[] }) => {
      for (const item of data) messages.push({ id: randomUUID(), ...item } as MessageRow);
      return { count: data.length };
    },
    count: async ({ where }: { where: MessageWhere }) => {
      await tick();
      return countMessages(where);
    },
    findMany: async ({ where }: { where: { threadId: string } }) =>
      messages.filter((row) => row.threadId === where.threadId),
    findFirst: async ({ where }: { where: { id: string; threadId: string } }) =>
      messages.find((row) => row.id === where.id && row.threadId === where.threadId) ?? null,
    findUnique: async ({ where }: { where: { id: string } }) =>
      messages.find((row) => row.id === where.id) ?? null,
    delete: async ({ where }: { where: { id: string } }) => {
      const found = messages.find((row) => row.id === where.id);
      removeMessages((row) => row.id === where.id);
      return found;
    },
    deleteMany: async ({ where }: { where: { threadId: string; createdAt?: DateFilter } }) =>
      removeMessages(
        (row) => row.threadId === where.threadId && matchesDate(row.createdAt, where.createdAt),
      ),
  };

  const chatDailyUsage = {
    findUnique: async ({ where }: { where: { userId_day_kind: UsageKey } }) => {
      await tick();
      const row = findUsage(where.userId_day_kind);
      return row === undefined ? null : { ...row };
    },
    upsert: async (args: {
      where: { userId_day_kind: UsageKey };
      create: UsageRow;
      update: { used: number };
    }) => {
      await tick();
      const row = findUsage(args.where.userId_day_kind);
      if (row === undefined) usage.push({ ...args.create });
      else row.used = args.update.used;
      return findUsage(args.where.userId_day_kind);
    },
    updateMany: async (args: {
      where: UsageKey & { used: { gt: number } };
      data: { used: { decrement: number } };
    }) => {
      const row = findUsage(args.where);
      if (row === undefined || row.used <= args.where.used.gt) return { count: 0 };
      row.used -= args.data.used.decrement;
      return { count: 1 };
    },
  };

  const client = { chatThread, chatMessage, chatDailyUsage };

  const $transaction = async <T>(work: (tx: unknown) => Promise<T>): Promise<T> => {
    const releases: (() => void)[] = [];
    const $executeRaw = async (_sql: TemplateStringsArray, key: string): Promise<number> => {
      const previous = locks.get(key) ?? Promise.resolve();
      let release = (): void => {};
      const held = new Promise<void>((resolve) => {
        release = () => resolve();
      });
      locks.set(
        key,
        previous.then(() => held),
      );
      await previous;
      releases.push(release);
      return 1;
    };
    try {
      return await work({ ...client, $executeRaw });
    } finally {
      for (const release of releases) release();
    }
  };

  return { ...client, $transaction, rows: { threads, messages, usage } };
}
