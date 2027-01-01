import { and, not, optionalFilters, or } from '@prisma/orm-postgres/orm-client';

import { createPrismaDouble } from '../index';

const contract = {
  domain: {
    namespaces: {
      public: {
        models: {
          Post: {
            fields: { id: {}, title: {}, views: {}, authorId: {}, createdAt: {} },
            relations: { author: { cardinality: 'N:1', to: { model: 'User' } } },
            storage: {
              table: 'posts',
              fields: {
                id: { column: 'id' },
                title: { column: 'title' },
                authorId: { column: 'author_id' },
              },
            },
          },
          User: {
            fields: { id: {}, name: {} },
            relations: { posts: { cardinality: '1:N', to: { model: 'Post' } } },
            storage: { table: 'users', fields: { id: { column: 'id' } } },
          },
        },
      },
    },
  },
  storage: {
    namespaces: {
      public: {
        entries: {
          table: {
            posts: {
              columns: { id: {}, title: {}, author_id: {} },
              primaryKey: { columns: ['id'] },
            },
            users: { columns: { id: {} } },
          },
        },
      },
    },
  },
};

describe('createPrismaDouble', () => {
  const post = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
    upsert: vi.fn(),
    count: vi.fn(),
    aggregate: vi.fn(),
    groupBy: vi.fn(),
  };
  const user = { findMany: vi.fn(), create: vi.fn() };
  const raw = { $queryRaw: vi.fn(), $executeRaw: vi.fn() };
  // The fluent client is typed per service from its contract; this spec has none.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createPrismaDouble<any>(contract, { post, user, ...raw });
  const posts = db.orm.public.Post;
  type Row = Record<string, Record<string, (value?: unknown) => never>>;

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('describes filters, order, paging and projection in one object', async () => {
    post.findMany.mockResolvedValue([{ id: '1' }]);
    const rows = await posts
      .where({ authorId: 'u' })
      .where((p: Row) => and(p['views']!['gte']!(1), p['views']!['lt']!(9)))
      .where((p: Row) => or(p['title']!['ilike']!('%x%'), p['title']!['isNull']!()))
      .orderBy([(p: Row) => p['createdAt']!['desc']!(), (p: Row) => p['id']!['asc']!()])
      .select('id')
      .limit(5)
      .offset(10)
      .all();
    expect(rows).toEqual([{ id: '1' }]);
    expect(post.findMany).toHaveBeenCalledWith({
      where: {
        authorId: 'u',
        views: { gte: 1, lt: 9 },
        OR: [{ title: { contains: 'x', mode: 'insensitive' } }, { title: null }],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { id: true },
      take: 5,
      skip: 10,
    });
  });

  it('keeps two conditions on one field that cannot merge', async () => {
    await posts
      .where({ id: 'a' })
      .where((p: Row) => not(p['id']!['in']!(['b'])))
      .where({ id: 'c' })
      .all();
    expect(post.findMany).toHaveBeenCalledWith({
      where: { id: 'a', NOT: { id: { in: ['b'] } }, AND: [{ id: 'c' }] },
    });
  });

  it('keeps every condition of a chain on one field', async () => {
    await posts.where({ id: 'a' }).where({ id: 'b' }).where({ id: 'c' }).all();
    expect(post.findMany).toHaveBeenCalledWith({
      where: { id: 'a', AND: [{ id: 'b' }, { id: 'c' }] },
    });
  });

  it('keeps the grouping when the groups are ordered and limited', async () => {
    type Agg = { count(): unknown };
    post.groupBy.mockResolvedValue([{ authorId: 'u', _count: { _all: 2 } }]);
    await posts
      .groupBy('authorId')
      .orderBy((p: Row) => p['authorId']!['asc']!())
      .limit(3)
      .aggregate((a: Agg) => ({ total: a.count() }));
    expect(post.groupBy).toHaveBeenCalledWith({
      by: ['authorId'],
      orderBy: { authorId: 'asc' },
      take: 3,
      _count: { _all: true },
    });
  });

  it('refuses a nested create of no rows', async () => {
    await expect(
      db.orm.public.User.create({
        name: 'n',
        posts: (p: { create(rows: unknown): unknown }) => p.create([]),
      }),
    ).rejects.toThrow('nested create of no Post rows');
  });

  it('adds only the optional filters that have a value', async () => {
    await posts.with(optionalFilters({ title: undefined, authorId: 'u' })).all();
    expect(post.findMany).toHaveBeenCalledWith({ where: { authorId: 'u' } });
  });

  it('reads a unique key with findUnique and anything else with findFirst', async () => {
    await expect(posts.where({ id: '1' }).first()).resolves.toBeNull();
    await posts.where({ title: 't' }).first();
    expect(post.findUnique).toHaveBeenCalledTimes(1);
    expect(post.findFirst).toHaveBeenCalledWith({ where: { title: 't' } });
  });

  it('answers an included count under the relation name', async () => {
    user.findMany.mockResolvedValue([{ id: 'u', _count: { posts: 3 } }]);
    const rows = await db.orm.public.User.include('posts', (p: { count(): unknown }) =>
      p.count(),
    ).all();
    expect(rows).toEqual([{ id: 'u', posts: 3 }]);
    expect(user.findMany).toHaveBeenCalledWith({
      include: { _count: { select: { posts: true } } },
    });
  });

  it('describes relation filters by the relation cardinality', async () => {
    type Relation = Record<string, { some(filter: unknown): never }>;
    await posts.where((p: Relation) => p['author']!.some({ name: 'n' })).all();
    await db.orm.public.User.where((u: Relation) => u['posts']!.some({ title: 't' })).all();
    expect(post.findMany).toHaveBeenCalledWith({ where: { author: { name: 'n' } } });
    expect(user.findMany).toHaveBeenCalledWith({ where: { posts: { some: { title: 't' } } } });
  });

  it('describes an increment, and answers a bulk write with its count', async () => {
    post.updateMany.mockResolvedValue({ count: 2 });
    type Tools = {
      fns: { raw(text: TemplateStringsArray, ...v: unknown[]): { returns(t: string): unknown } };
    };
    const count = await posts.where({ id: '1' }).updateAndCount((p: Row, { fns }: Tools) => ({
      views: fns.raw`${p['views']} + ${2}`.returns('pg/int4@1'),
    }));
    expect(count).toBe(2);
    expect(post.updateMany).toHaveBeenCalledWith({
      where: { id: '1' },
      data: { views: { increment: 2 } },
    });
  });

  it('describes a nested create and an upsert by its conflict key', async () => {
    await db.orm.public.User.create({
      name: 'n',
      posts: (p: { create(rows: unknown): unknown }) => p.create([{ title: 't' }]),
    });
    expect(user.create).toHaveBeenCalledWith({
      data: { name: 'n', posts: { create: [{ title: 't' }] } },
    });
    await posts.upsert({
      create: { id: '1', title: 't' },
      update: { title: 'u' },
      conflictOn: ['id'],
    });
    expect(post.upsert).toHaveBeenCalledWith({
      where: { id: '1' },
      create: { id: '1', title: 't' },
      update: { title: 'u' },
    });
  });

  it('answers aggregates and groups by their own names', async () => {
    type Agg = Record<string, (field?: string) => unknown>;
    post.count.mockResolvedValue(4);
    post.aggregate.mockResolvedValue({ _count: { _all: 2 }, _sum: { views: 7 } });
    post.groupBy.mockResolvedValue([{ authorId: 'u', _count: { _all: 2 } }]);
    await expect(posts.aggregate((a: Agg) => ({ total: a['count']!() }))).resolves.toEqual({
      total: 4,
    });
    await expect(
      posts.aggregate((a: Agg) => ({ total: a['count']!(), views: a['sum']!('views') })),
    ).resolves.toEqual({ total: 2, views: 7 });
    await expect(
      posts.groupBy('authorId').aggregate((a: Agg) => ({ total: a['count']!() })),
    ).resolves.toEqual([{ authorId: 'u', total: 2 }]);
  });

  it('is as strict as Prisma 8', async () => {
    expect(() => posts.where({ nope: 1 })).toThrow('no field nope');
    expect(() => posts.where({ id: undefined })).toThrow('refuses undefined');
    expect(() => posts.where((p: Row) => p['id']!['in']!([undefined]))).toThrow(
      'refuses undefined',
    );
    await expect(posts.updateAndCount({ title: 't' })).rejects.toThrow('without a filter');
    await expect(posts.deleteAndCount()).rejects.toThrow('without a filter');
    await expect(posts.where({ id: '1' }).deleteFirst()).rejects.toThrow('no Post handler');
  });

  it('runs a transaction on itself, or through the spec handler', async () => {
    post.count.mockResolvedValue(1);
    type Client = { orm: { public: { Post: typeof posts } } };
    const count = (tx: Client) =>
      tx.orm.public.Post.aggregate((a: { count(): unknown }) => ({ total: a.count() }));
    await expect(db.transaction(count)).resolves.toEqual({ total: 1 });
    const inner = { post: { count: vi.fn().mockResolvedValue(9) } };
    const $transaction = vi.fn(async (work: (tx: unknown) => unknown) => work(inner));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const outer = createPrismaDouble<any>(contract, { $transaction });
    await expect(outer.transaction(count, { timeout: 5 })).resolves.toEqual({ total: 9 });
    expect($transaction).toHaveBeenCalledWith(expect.any(Function), { timeout: 5 });
  });

  it('hands raw SQL its text and values', async () => {
    raw.$queryRaw.mockResolvedValue([{ ok: 1 }]);
    raw.$executeRaw.mockResolvedValue(3);
    await expect(db.query(db.raw.sql`SELECT ${1}`.returnsRow({}).build())).resolves.toEqual([
      { ok: 1 },
    ]);
    await expect(db.execute(db.raw.sql`DELETE ${2}`.affectedCount().build())).resolves.toEqual({
      affectedRows: 3,
    });
    expect(raw.$queryRaw).toHaveBeenCalledWith(['SELECT ', ''], 1);
  });
});
