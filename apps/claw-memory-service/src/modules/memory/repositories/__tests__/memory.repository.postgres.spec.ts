import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { MemorySensitivity, MemoryType } from '../../../../generated/prisma';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreateMemoryData } from '../../types/memory.types';
import { MemoryRepository } from '../memory.repository';

const HOUR_MS = 3_600_000;
const past = (): Date => new Date(Date.now() - HOUR_MS);
const future = (): Date => new Date(Date.now() + HOUR_MS);
/** A 768-dimension unit vector pointing along one axis. */
const axis = (index: number): number[] =>
  Array.from({ length: 768 }, (_, at) => (at === index ? 1 : 0));

describe.skipIf(!specDatabaseUrl)('MemoryRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: MemoryRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new MemoryRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = (
    userId: string,
    extra: Partial<CreateMemoryData> = {},
  ): ReturnType<MemoryRepository['create']> =>
    repository.create({ userId, type: MemoryType.FACT, content: `c-${randomUUID()}`, ...extra });
  const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

  it('stores every field, keeps the vector out of reads and finds by id and source message', async () => {
    const userId = randomUUID();
    const expiresAt = future();
    const created = await make(userId, {
      sourceThreadId: 't1',
      sourceMessageId: 'msg1',
      tags: ['a', 'b'],
      category: 'work',
      priority: 7,
      confidence: 0.25,
      expiresAt,
      provenanceJson: { from: 'chat', nested: { n: 1 } },
    });

    const read = await repository.findById(created.id);
    expect(read).toMatchObject({
      tags: ['a', 'b'],
      priority: 7,
      confidence: 0.25,
      isEnabled: true,
      pinned: false,
      provenanceJson: { from: 'chat', nested: { n: 1 } },
    });
    expect(read?.expiresAt?.getTime()).toBe(expiresAt.getTime());
    expect(Math.abs((read?.createdAt.getTime() ?? 0) - Date.now())).toBeLessThan(60_000);
    expect(read).not.toHaveProperty('embedding');
    expect((await repository.findBySourceMessage(userId, 'msg1'))?.id).toBe(created.id);
    expect(await repository.findBySourceMessage(randomUUID(), 'msg1')).toBeNull();
    expect(await repository.findById('missing')).toBeNull();
  });

  it('holds the limit under concurrent writers and has none when null', async () => {
    const userId = randomUUID();
    const data = (): CreateMemoryData => ({ userId, type: MemoryType.FACT, content: randomUUID() });
    const results = await Promise.all(
      [1, 2, 3, 4].map(async () => repository.createWithinLimit(data(), 2)),
    );

    expect(results.filter((row) => row !== null)).toHaveLength(2);
    expect(await repository.createWithinLimit(data(), null)).not.toBeNull();
    expect(await repository.countAll({ userId })).toBe(3);
  });

  it('filters the list by every field and never returns another user', async () => {
    const userId = randomUUID();
    const match = await make(userId, {
      type: MemoryType.PREFERENCE,
      scope: 'THREAD',
      scopeRef: 't9',
      source: 'IMPORTED',
      sensitivity: MemorySensitivity.SENSITIVE,
      category: 'food',
      tags: ['x', 'y'],
      pinned: true,
      content: 'Likes 100% PASTA_bake',
    });
    const other = await make(userId, { content: 'Likes 100 pasta bake' });
    await make(randomUUID(), { tags: ['x'], content: 'Likes 100% PASTA_bake' });

    const found = await repository.findAll(
      {
        userId,
        type: MemoryType.PREFERENCE,
        isEnabled: true,
        scope: 'THREAD',
        scopeRef: 't9',
        source: 'IMPORTED',
        sensitivity: MemorySensitivity.SENSITIVE,
        category: 'food',
        tag: 'y',
        pinnedOnly: true,
        search: '0% pasta_',
      },
      1,
      10,
    );
    expect(ids(found)).toEqual([match.id]);
    expect(await repository.countAll({ userId, search: '' })).toBe(2);
    expect(await repository.countAll({ userId, tag: 'x' })).toBe(1);
    expect(ids(await repository.findAll({ userId, sort: 'oldest' }, 2, 1))).toEqual([other.id]);
  });

  it('orders by each sort', async () => {
    const userId = randomUUID();
    const first = await make(userId, { confidence: 0.9, expiresAt: future() });
    const second = await make(userId, { confidence: 0.1, expiresAt: past() });
    await repository.incrementUseCount(first.id);
    const list = async (sort?: 'oldest' | 'most_used' | 'lowest_confidence' | 'expiring_soon') =>
      ids(await repository.findAll({ userId, sort }, 1, 10));

    expect(await list()).toEqual([second.id, first.id]);
    expect(await list('oldest')).toEqual([first.id, second.id]);
    expect(await list('most_used')).toEqual([first.id, second.id]);
    expect(await list('lowest_confidence')).toEqual([second.id, first.id]);
    expect(await list('expiring_soon')).toEqual([second.id, first.id]);
    expect(await repository.findById(first.id)).toMatchObject({ useCount: 1 });
    expect((await repository.findById(first.id))?.lastUsedAt).toBeInstanceOf(Date);
  });

  it('updates every field, clears nullable ones, tolerates an empty edit and deletes', async () => {
    const { id } = await make(randomUUID(), { category: 'a', expiresAt: future() });
    const updated = await repository.update(id, {
      type: MemoryType.INSTRUCTION,
      content: 'new',
      isEnabled: false,
      scope: 'PROJECT',
      scopeRef: 'p',
      tags: ['z'],
      category: null,
      priority: 1,
      retentionPolicy: 'EXPIRING',
      expiresAt: null,
      sensitivity: MemorySensitivity.REDACTED,
      pinned: true,
      pausedUntil: future(),
    });
    expect(updated).toMatchObject({
      type: 'INSTRUCTION',
      content: 'new',
      category: null,
      expiresAt: null,
      tags: ['z'],
      pinned: true,
    });
    expect(updated).not.toHaveProperty('embedding');
    expect(await repository.update(id, {})).toMatchObject({ id, content: 'new' });
    await expect(repository.update('missing', { priority: 1 })).rejects.toThrow('MemoryRecord');

    expect((await repository.delete(id)).id).toBe(id);
    await expect(repository.delete(id)).rejects.toThrow('MemoryRecord');
    await expect(repository.incrementUseCount(id)).rejects.toThrow('MemoryRecord');
  });

  it('lists enabled memories pinned first, skipping paused and disabled ones', async () => {
    const userId = randomUUID();
    const pinned = await make(userId, { pinned: true });
    const resumed = await make(userId);
    await repository.update(resumed.id, { pausedUntil: past() });
    const paused = await make(userId);
    await repository.update(paused.id, { pausedUntil: future() });
    const off = await make(userId);
    await repository.update(off.id, { isEnabled: false });

    expect(ids(await repository.findEnabledByUserId(userId, 10))).toEqual([pinned.id, resumed.id]);
  });

  it('finds learned preferences, similar and exact content', async () => {
    const userId = randomUUID();
    const pref = await make(userId, { type: MemoryType.PREFERENCE, content: 'Send_Mail short' });
    const second = await make(userId, { type: MemoryType.PREFERENCE, content: 'sendXmail long' });
    await make(userId, { content: 'send_mail fact' });

    expect(ids(await repository.findLearnedPreferences(userId, 'send_mail', 5))).toEqual([pref.id]);
    expect(ids(await repository.findLearnedPreferences(userId, '', 5))).toEqual([
      second.id,
      pref.id,
    ]);
    expect(ids(await repository.findLearnedPreferences(userId, undefined, 1))).toEqual([second.id]);
    expect(await repository.existsSimilar(userId, MemoryType.PREFERENCE, 'SEND_MAIL')).toBe(true);
    expect(await repository.existsSimilar(userId, MemoryType.PREFERENCE, 'send%long')).toBe(false);
    expect(await repository.existsByExactContent(userId, 'nope', 'sendXmail long')).toBe(true);
    expect(await repository.existsByExactContent(userId, 'sendXmail')).toBe(false);
    expect(await repository.existsByExactContent(randomUUID(), 'sendXmail long')).toBe(false);
  });

  it('reports only enabled memories whose expiry has passed', async () => {
    const userId = randomUUID();
    const expired = await make(userId, { expiresAt: new Date('2001-01-01T00:00:00Z') });
    await make(userId, { expiresAt: future() });

    const found = ids(await repository.findExpired(new Date('2001-01-02T00:00:00Z'), 100));
    expect(found).toContain(expired.id);
    await repository.update(expired.id, { isEnabled: false });
    expect(ids(await repository.findExpired(new Date('2001-01-02T00:00:00Z'), 100))).not.toContain(
      expired.id,
    );
  });

  it('retrieves only the scopes the turn belongs to, pinned then priority first', async () => {
    const userId = randomUUID();
    const user = await make(userId, { priority: 10 });
    const thread = await make(userId, { scope: 'THREAD', scopeRef: 't', priority: 20 });
    const workspace = await make(userId, { scope: 'WORKSPACE', scopeRef: 'w', pinned: true });
    const project = await make(userId, { scope: 'PROJECT', scopeRef: 'p', priority: 5 });
    await make(userId, { scope: 'THREAD', scopeRef: 'other' });
    await make(userId, { expiresAt: past() });

    expect(ids(await repository.findByUserScopeForRetrieval(userId, 't', 'w', 'p', 10))).toEqual([
      workspace.id,
      thread.id,
      user.id,
      project.id,
    ]);
    expect(
      ids(
        await repository.findByUserScopeForRetrieval(userId, undefined, undefined, undefined, 10),
      ),
    ).toEqual([user.id]);
  });

  it('ranks embedded memories by cosine similarity within scope', async () => {
    const userId = randomUUID();
    const near = await make(userId);
    const far = await make(userId, { scope: 'THREAD', scopeRef: 't' });
    const hidden = await make(userId, { scope: 'PROJECT', scopeRef: 'p' });
    const expired = await make(userId, { expiresAt: past() });
    await make(userId);
    await repository.upsertEmbedding(near.id, axis(0));
    await repository.upsertEmbedding(far.id, axis(1));
    await repository.upsertEmbedding(hidden.id, axis(0));
    await repository.upsertEmbedding(expired.id, axis(0));

    const hits = await repository.cosineSearch({ userId, threadId: 't' }, axis(0), 10);
    expect(hits.map((hit) => hit.memoryId)).toEqual([near.id, far.id]);
    expect(hits.map((hit) => hit.score)).toEqual([1, 0]);
    const wide = await repository.cosineSearch(
      { userId, workspaceId: 'w', projectId: 'p' },
      axis(0),
      1,
    );
    expect(wide).toHaveLength(1);
    expect((await repository.findById(near.id))?.embeddedAt).toBeInstanceOf(Date);
  });
});
