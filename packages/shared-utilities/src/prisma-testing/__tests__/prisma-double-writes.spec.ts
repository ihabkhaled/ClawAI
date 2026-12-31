import { and } from '@prisma/orm-postgres/orm-client';

import { createPrismaDouble } from '../index';

const contract = {
  domain: {
    namespaces: {
      public: {
        models: {
          Post: {
            fields: { id: {}, title: {}, views: {}, authorId: {}, createdAt: {} },
            relations: {
              author: { cardinality: 'N:1', to: { model: 'User' } },
              tags: { cardinality: '1:N', to: { model: 'Tag' } },
            },
            storage: {
              table: 'posts',
              fields: { id: { column: 'id' }, authorId: { column: 'author_id' } },
            },
          },
          Tag: {
            fields: { id: {}, label: {} },
            storage: { table: 'tags', fields: { id: { column: 'id' } } },
          },
          User: {
            fields: { id: {}, name: {} },
            storage: { table: 'users', fields: { id: { column: 'id' } } },
          },
        },
      },
    },
  },
  storage: { namespaces: { public: { entries: {} } } },
};

/** The fluent client is typed per service from its contract; this spec has none. */
type Query = { [method: string]: (...args: unknown[]) => Query };
type Client = { orm: { public: { Post: Query } } };
type Field = Record<string, (value?: unknown) => unknown>;
type Row = Record<string, Field>;
type Fns = { fns: Record<string, (...args: unknown[]) => unknown> };
type Mutator = Record<string, (input?: unknown) => Mutator>;

describe('createPrismaDouble writes and clauses', () => {
  const post = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
    createManyAndReturn: vi.fn(),
    update: vi.fn(),
    updateManyAndReturn: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
    deleteManyAndReturn: vi.fn(),
    groupBy: vi.fn(),
  };
  const posts = createPrismaDouble<Client>(contract, { post }).orm.public.Post;
  const one = (): Query => posts['where']!({ id: '1' });

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('passes cursor, distinct, lock and first-with-filter through to the handler', async () => {
    await posts['cursor']!({ id: '1' })['distinct']!('title')['all']!();
    expect(post.findMany).toHaveBeenLastCalledWith({ cursor: { id: '1' }, distinct: ['title'] });
    await posts['distinctOn']!('views')['forUpdate']!({ skipLocked: true })['all']!();
    expect(post.findMany).toHaveBeenLastCalledWith({
      distinct: ['views'],
      lock: { mode: 'update', skipLocked: true },
    });
    for (const [method, mode] of [
      ['forNoKeyUpdate', 'no key update'],
      ['forShare', 'share'],
      ['forKeyShare', 'key share'],
    ] as const) {
      await posts[method]!()['all']!();
      expect(post.findMany).toHaveBeenLastCalledWith({ lock: { mode } });
    }
    await posts['first']!({ title: 't' });
    expect(post.findFirst).toHaveBeenCalledWith({ where: { title: 't' } });
  });

  it('nests included relations and counts inside a select', async () => {
    await posts['select']!('id')['include']!('tags', (tags: Query) =>
      tags['where']!({ label: 'a' })['count']!(),
    )['include']!('author', (author: Query) => author['select']!('name'))['all']!();
    expect(post.findMany).toHaveBeenCalledWith({
      select: {
        id: true,
        _count: { select: { tags: { where: { label: 'a' } } } },
        author: { select: { name: true } },
      },
    });
  });

  it('describes having conditions over groups', async () => {
    type Having = Record<string, (field?: string) => Record<string, (value: unknown) => never>>;
    post.groupBy.mockResolvedValue([{ authorId: 'u', _count: { _all: 3 } }]);
    const rows = await posts['groupBy']!('authorId')['having']!((h: Having) =>
      and(h['count']!()['gt']!(1), h['sum']!('views')['lte']!(9)),
    )['aggregate']!((a: Record<string, () => unknown>) => ({ total: a['count']!() }));
    expect(rows).toEqual([{ authorId: 'u', total: 3 }]);
    expect(post.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ having: { count: { gt: 1 }, sum: { views: { lte: 9 } } } }),
    );
  });

  it('runs the bulk creates and returns their rows or count', async () => {
    post.createManyAndReturn.mockResolvedValue([{ id: '1' }]);
    post.createMany.mockResolvedValue({ count: 2 });
    await expect(posts['createAll']!([{ title: 'a' }])).resolves.toEqual([{ id: '1' }]);
    await expect(
      posts['createAndCount']!([{ title: 'a' }, { title: 'b' }], { onConflict: 'skip' }),
    ).resolves.toBe(2);
    expect(post.createMany).toHaveBeenCalledWith({
      data: [{ title: 'a' }, { title: 'b' }],
      skipDuplicates: true,
    });
    post.createManyAndReturn.mockResolvedValue(undefined);
    await expect(posts['createAll']!([])).resolves.toEqual([]);
    post.createMany.mockResolvedValue(5);
    await expect(posts['createAndCount']!([])).resolves.toBe(5);
    post.createMany.mockResolvedValue(null);
    await expect(posts['createAndCount']!([])).resolves.toBe(0);
  });

  it('runs filtered updates and deletes, answering empty when the handler does', async () => {
    post.update.mockResolvedValue({ id: '1' });
    await expect(one()['updateFirst']!({ title: 'n' })).resolves.toEqual({ id: '1' });
    post.update.mockResolvedValue(undefined);
    await expect(one()['updateFirst']!({})).resolves.toBeNull();
    post.updateManyAndReturn.mockResolvedValue([{ id: '1' }]);
    await expect(one()['updateAll']!({ title: 'n' })).resolves.toEqual([{ id: '1' }]);
    post.updateManyAndReturn.mockResolvedValue(undefined);
    await expect(one()['updateAll']!({})).resolves.toEqual([]);
    post.delete.mockResolvedValue({ id: '1' });
    await expect(one()['deleteFirst']!()).resolves.toEqual({ id: '1' });
    post.delete.mockResolvedValue(undefined);
    await expect(one()['deleteFirst']!()).resolves.toBeNull();
    post.deleteManyAndReturn.mockResolvedValue([{ id: '1' }]);
    await expect(one()['deleteAll']!()).resolves.toEqual([{ id: '1' }]);
    post.deleteManyAndReturn.mockResolvedValue(undefined);
    await expect(one()['deleteAll']!()).resolves.toEqual([]);
    expect(post.deleteManyAndReturn).toHaveBeenLastCalledWith({ where: { id: '1' } });
  });

  it('reads comparisons, like patterns, null checks and ordering back', async () => {
    await posts['where']!((p: Row) => p['title']!['like']!('a%'))['where']!((p: Row) =>
      p['authorId']!['ilike']!('%a'),
    )['where']!((p: Row) => p['id']!['neq']!('x'))['where']!((p: Row) =>
      p['views']!['isNotNull']!(),
    )['orderBy']!((p: Row) => p['views']!['desc']!({ nulls: 'last' }))['all']!();
    expect(post.findMany).toHaveBeenCalledWith({
      where: {
        title: { startsWith: 'a' },
        authorId: { endsWith: 'a', mode: 'insensitive' },
        id: { not: 'x' },
        views: { not: null },
      },
      orderBy: { views: { sort: 'desc', nulls: 'last' } },
    });
    await posts['where']!((p: Row) => p['title']!['like']!('plain'))['all']!();
    expect(post.findMany).toHaveBeenLastCalledWith({ where: { title: { equals: 'plain' } } });
    await posts['where']!((p: Row) => p['title']!['like']!(7))['all']!();
    expect(post.findMany).toHaveBeenLastCalledWith({ where: { title: { like: 7 } } });
  });

  it('describes raw and named functions in writes, filters and ordering', async () => {
    type Tag = (text: TemplateStringsArray, ...values: unknown[]) => unknown;
    await one()['updateFirst']!((p: Row, { fns }: Fns) => {
      const raw = fns['raw'] as unknown as Tag;
      return {
        views: raw`${p['views']} - ${1}`,
        id: raw`${p['views']} + 1`,
        authorId: raw`${p['views']} - 3`,
        title: raw`lower(${p['title']}, ${'x'})`,
        createdAt: fns['add']!(p['createdAt'], 2),
      };
    });
    expect(post.update).toHaveBeenCalledWith({
      where: { id: '1' },
      data: {
        views: { decrement: 1 },
        id: { increment: 1 },
        authorId: { decrement: 3 },
        title: { raw: 'lower(?, ?)', values: ['<title>', 'x'] },
        createdAt: { increment: 2 },
      },
    });
    await posts['where']!((p: Row, { fns, indexes }: Fns & { indexes: Record<string, unknown> }) =>
      fns['matches']!(p['title'], indexes['search']),
    )['all']!();
    expect(post.findMany).toHaveBeenLastCalledWith({
      where: { matches: ['<title>', '<index search>'] },
    });
    type Ranked = { asc(): unknown; desc(): unknown };
    await posts['orderBy']!([
      (p: Row, { fns }: Fns) => (fns['rank']!(p['title']) as Ranked).asc(),
      (p: Row, { fns }: Fns) => (fns['rank']!(p['title']) as Ranked).desc(),
    ])['all']!();
    expect(post.findMany).toHaveBeenLastCalledWith({
      orderBy: [
        { raw: { rank: ['<title>'] }, direction: 'asc' },
        { raw: { rank: ['<title>'] }, direction: 'desc' },
      ],
    });
  });

  it('describes none and every relation filters, and refuses unreadable ones', async () => {
    type Relation = Record<string, Record<string, (filter?: unknown) => never>>;
    await posts['where']!((p: Relation) => p['tags']!['none']!())['all']!();
    await posts['where']!((p: Relation) => p['author']!['every']!({ name: 'n' }))['all']!();
    expect(post.findMany).toHaveBeenNthCalledWith(1, { where: { tags: { none: {} } } });
    expect(post.findMany).toHaveBeenNthCalledWith(2, {
      where: { author: { every: { name: 'n' } } },
    });
    expect(() => posts['where']!(() => undefined)).toThrow('returned nothing');
    expect(() => posts['where']!('text')).toThrow('was given text');
    expect(() => posts['where']!({ accept: true, kind: 'other' })).toThrow('cannot read a other');
    expect(() => posts['include']!('nope')).toThrow('has no relation nope');
  });

  it('describes every nested relation write', async () => {
    const written = async (write: (m: Mutator) => unknown): Promise<unknown> => {
      post.update.mockClear();
      await one()['updateFirst']!({ tags: write });
      return post.update.mock.calls[0]?.[0];
    };
    const tags = (value: unknown): unknown => ({ where: { id: '1' }, data: { tags: value } });

    expect(await written((m) => m['create']!({ label: 'a' }))).toEqual(
      tags({ create: { label: 'a' } }),
    );
    expect(await written((m) => m['connect']!({ id: 't' }))).toEqual(
      tags({ connect: { id: 't' } }),
    );
    expect(await written((m) => [m['disconnect']!(), m['deleteFirst']!()])).toEqual(
      tags({ disconnect: true, delete: true }),
    );
    expect(await written((m) => m['disconnect']!({ id: 't' }))).toEqual(
      tags({ disconnect: { id: 't' } }),
    );
    expect(
      await written((m) => m['where']!({ label: 'a' })['updateFirst']!({ label: 'b' })),
    ).toEqual(tags({ update: { where: { label: 'a' }, data: { label: 'b' } } }));
    expect(await written((m) => m['updateAll']!({ label: 'b' }))).toEqual(
      tags({ updateMany: { data: { label: 'b' } } }),
    );
    expect(await written((m) => m['deleteAll']!())).toEqual(tags({ deleteMany: {} }));
    await expect(one()['updateFirst']!({ tags: 'x' })).rejects.toThrow('written with a callback');
  });
});
