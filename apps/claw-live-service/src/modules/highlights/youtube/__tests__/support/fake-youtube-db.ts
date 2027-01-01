import {
  fakeMatches,
  type FakeRow,
} from '../../../jobs/__tests__/fixtures/highlight-fake-table.fixture';

/**
 * An in-memory Prisma for the tables publishing reads and writes. It applies the real `where`
 * clauses, enforces the unique keys, answers with copies (so a stale read stays stale, as in
 * Postgres) and updates a matched row without yielding, like a conditional UPDATE.
 */
type Args = {
  where?: FakeRow;
  data?: FakeRow | FakeRow[];
  create?: FakeRow;
  update?: FakeRow;
  take?: number;
  orderBy?: FakeRow | FakeRow[];
  skipDuplicates?: boolean;
};

type Relations = Record<string, (row: FakeRow) => unknown>;

class UniqueViolation extends Error {
  readonly sqlState = '23505';
  readonly constraint = 'fake_unique';
}

function plain(value: unknown): value is FakeRow {
  return typeof value === 'object' && value !== null && !(value instanceof Date);
}

function read(row: FakeRow, key: string): unknown {
  return Reflect.get(row, key) as unknown;
}

function resolved(current: unknown, value: unknown): unknown {
  if (plain(value) && 'increment' in value) {
    return (current as number) + (value['increment'] as number);
  }
  return plain(value) && 'decrement' in value
    ? (current as number) - (value['decrement'] as number)
    : value;
}

function assign(row: FakeRow, data: FakeRow): FakeRow {
  const changed = Object.entries(data)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => [key, resolved(read(row, key), value)]);
  return { ...row, ...Object.fromEntries(changed) };
}

function sortValue(value: unknown): number | string {
  return value instanceof Date ? value.getTime() : ((value ?? 0) as number | string);
}

export class FakeDbTable {
  readonly rows: FakeRow[] = [];
  relations: Relations = {};
  private sequence = 0;

  constructor(
    private readonly name: string,
    private readonly unique: readonly (readonly string[])[] = [],
    private readonly defaults: () => FakeRow = () => ({}),
  ) {}

  add(row: FakeRow): FakeRow {
    this.sequence += 1;
    const stored: FakeRow = {
      id: `${this.name}${String(this.sequence)}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...this.defaults(),
      ...row,
    };
    this.assertUnique(stored, null);
    this.rows.push(stored);
    return stored;
  }

  /** The stored row itself, for a test to read or change. */
  get(id: string): FakeRow {
    const row = this.rows.find((candidate) => candidate['id'] === id);
    if (row === undefined) throw new Error(`fake db: no ${this.name} ${id}`);
    return row;
  }

  findMany = async (args: Args = {}): Promise<FakeRow[]> => this.select(args);

  findFirst = async (args: Args = {}): Promise<FakeRow | null> => this.select(args)[0] ?? null;

  findUnique = async (args: Args): Promise<FakeRow | null> => this.select(args)[0] ?? null;

  count = async (args: Args = {}): Promise<number> => this.select({ where: args.where }).length;

  create = async (args: Args): Promise<FakeRow> =>
    this.view(this.add({ ...(args.data as FakeRow) }));

  createMany = async (args: Args): Promise<{ count: number }> => {
    let count = 0;
    for (const data of args.data as FakeRow[]) {
      try {
        this.add({ ...data });
        count += 1;
      } catch (error) {
        if (args.skipDuplicates !== true) throw error;
      }
    }
    return { count };
  };

  updateMany = async (args: Args): Promise<{ count: number }> => {
    const found = this.matching(args.where);
    for (const row of found) this.write(row, args.data as FakeRow);
    return { count: found.length };
  };

  upsert = async (args: Args): Promise<FakeRow> => {
    const [row] = this.matching(args.where);
    if (row === undefined) return this.view(this.add({ ...args.create }));
    this.write(row, args.update ?? {});
    return this.view(row);
  };

  deleteMany = async (args: Args = {}): Promise<{ count: number }> => {
    const found = this.matching(args.where);
    for (const row of found) this.rows.splice(this.rows.indexOf(row), 1);
    return { count: found.length };
  };

  private write(row: FakeRow, data: FakeRow): void {
    const next = assign(row, { updatedAt: new Date(), ...data });
    this.assertUnique(next, row);
    Object.assign(row, next);
  }

  private assertUnique(next: FakeRow, current: FakeRow | null): void {
    for (const fields of this.unique) {
      if (fields.some((field) => (read(next, field) ?? null) === null)) continue;
      const clash = this.rows.some(
        (row) => row !== current && fields.every((field) => read(row, field) === read(next, field)),
      );
      if (clash) throw new UniqueViolation(`unique ${this.name}(${fields.join(',')})`);
    }
  }

  private view(row: FakeRow): FakeRow {
    const copy: FakeRow = { ...row };
    for (const [key, resolve] of Object.entries(this.relations)) {
      Reflect.set(copy, key, resolve(row));
    }
    return copy;
  }

  private matching(where: FakeRow = {}): FakeRow[] {
    return this.rows.filter((row) => fakeMatches(this.view(row), where));
  }

  private select(args: Args): FakeRow[] {
    const found = this.matching(args.where).map((row) => this.view(row));
    const orders = [args.orderBy ?? []].flat();
    found.sort((left, right) => {
      for (const order of orders) {
        for (const [field, direction] of Object.entries(order)) {
          const first = sortValue(read(left, field));
          const second = sortValue(read(right, field));
          if (first !== second) {
            const result = first < second ? -1 : 1;
            return direction === 'desc' ? -result : result;
          }
        }
      }
      return 0;
    });
    return found.slice(0, args.take ?? found.length);
  }
}

export class FakeYoutubeDb {
  readonly highlightYoutubeAppConfig = new FakeDbTable('app', [['id']]);
  readonly highlightOauthState = new FakeDbTable('state', [['stateHash']], () => ({
    usedAt: null,
  }));
  readonly highlightYoutubeAccount = new FakeDbTable('account', [['userId', 'channelId']], () => ({
    tokenVersion: 0,
    refreshLeaseExpiresAt: null,
    lastVerifiedAt: null,
  }));
  readonly highlightPublication = new FakeDbTable(
    'publication',
    [['activeKey'], ['userId', 'idempotencyKey', 'renditionId']],
    () => ({
      status: 'QUEUED',
      activeKey: null,
      errorCode: null,
      uploadSessionCipher: null,
      bytesSent: 0n,
      totalBytes: null,
      videoId: null,
      videoCheckedAt: null,
      videoIdRemovedAt: null,
      attempts: 0,
      nextAttemptAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      generation: 0,
      publishedAt: null,
      publishAt: null,
      scheduleGapMinutes: null,
      scheduleHash: null,
      finishedEventPendingAt: null,
    }),
  );
  readonly highlightYoutubeQuotaDay = new FakeDbTable('day', [['day']]);
  readonly highlightYoutubeUserQuotaDay = new FakeDbTable('userDay', [['userId', 'day']]);
  readonly highlightTiktokAppConfig = new FakeDbTable('tiktokApp', [['id']]);
  readonly highlightTiktokAccount = new FakeDbTable('tiktokAccount', [['openId']], () => ({
    status: 'ACTIVE',
    tokenVersion: 0,
    refreshLeaseExpiresAt: null,
  }));
  readonly highlightTiktokPost = new FakeDbTable(
    'tiktokPost',
    [['activeKey'], ['userId', 'idempotencyKey', 'renditionId']],
    () => ({
      status: 'QUEUED',
      activeKey: null,
      heldAt: null,
      releasedAt: null,
      initStartedAt: null,
      publishId: null,
      postId: null,
      pullExpiresAt: null,
      errorCode: null,
      failReason: null,
      attempts: 0,
      nextAttemptAt: null,
      leaseOwner: null,
      leaseExpiresAt: null,
      generation: 0,
      publishedAt: null,
    }),
  );
  readonly highlightTiktokSend = new FakeDbTable('tiktokSend', [['id']]);
  readonly highlightClipEdit = new FakeDbTable('clipEdit', [['activeKey']]);
  readonly highlightJob = new FakeDbTable('job');
  readonly highlightClip = new FakeDbTable('clip');
  readonly highlightRendition = new FakeDbTable('rendition');
  readonly highlightAsset = new FakeDbTable('asset', [], () => ({ deletedAt: null }));

  constructor() {
    const one = (table: FakeDbTable, id: unknown): FakeRow => {
      const row = table.rows.find((candidate) => candidate['id'] === id);
      return row === undefined ? {} : { ...row };
    };
    const clip = (id: unknown): FakeRow => {
      const row = one(this.highlightClip, id);
      return { ...row, job: one(this.highlightJob, row['jobId']) };
    };
    const renditionsOf = (clipId: unknown): FakeRow[] =>
      this.highlightRendition.rows
        .filter((row) => row['clipId'] === clipId)
        .sort((a, b) => (b['renderVersion'] as number) - (a['renderVersion'] as number))
        .map((row) => ({ ...row }));
    this.highlightPublication.relations = {
      account: (row) => one(this.highlightYoutubeAccount, row['accountId']),
      rendition: (row) => {
        const rendition = one(this.highlightRendition, row['renditionId']);
        return { ...rendition, clip: one(this.highlightClip, rendition['clipId']) };
      },
      job: (row) => one(this.highlightJob, row['jobId']),
    };
    this.highlightTiktokPost.relations = {
      account: (row) => one(this.highlightTiktokAccount, row['accountId']),
      clip: (row) => clip(row['clipId']),
      job: (row) => one(this.highlightJob, row['jobId']),
    };
    this.highlightClip.relations = {
      job: (row) => one(this.highlightJob, row['jobId']),
      renditions: (row) => renditionsOf(row['id']),
    };
    this.highlightAsset.relations = {
      job: (row) => one(this.highlightJob, row['jobId']),
    };
    this.highlightJob.relations = {
      clips: (row) =>
        this.highlightClip.rows
          .filter((item) => item['jobId'] === row['id'] && item['status'] === 'READY')
          .map((item) => ({ ...clip(item['id']), renditions: renditionsOf(item['id']) })),
    };
  }

  $executeRaw = async (..._query: unknown[]): Promise<number> => 1;

  /** Who holds each advisory lock key: the promise that resolves when it is released. */
  private readonly locks = new Map<unknown, Promise<void>>();

  async $transaction(work: unknown): Promise<unknown> {
    if (typeof work !== 'function') return Promise.all(work as Promise<unknown>[]);
    const releases: (() => void)[] = [];
    const tx = Object.create(this) as this;
    // The only raw statement used in a transaction is `pg_advisory_xact_lock(<key>)`.
    tx.$executeRaw = async (_text: unknown, key?: unknown): Promise<number> => {
      const before = this.locks.get(key) ?? Promise.resolve();
      const held = new Promise<void>((release) => releases.push(release));
      this.locks.set(
        key,
        before.then(() => held),
      );
      await before;
      return 1;
    };
    try {
      return await (work as (tx: this) => Promise<unknown>)(tx);
    } finally {
      for (const release of releases) release();
    }
  }
}
