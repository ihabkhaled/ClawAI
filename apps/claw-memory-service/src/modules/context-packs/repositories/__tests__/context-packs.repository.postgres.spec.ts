import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ContextPackScope } from '../../../../generated/prisma';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { CreateContextPackData } from '../../types/context-packs.types';
import { ContextPacksRepository } from '../context-packs.repository';

const HOUR_MS = 3_600_000;
const axis = (index: number): number[] =>
  Array.from({ length: 768 }, (_, at) => (at === index ? 1 : 0));

describe.skipIf(!specDatabaseUrl)('ContextPacksRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ContextPacksRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ContextPacksRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const make = (
    userId: string,
    extra: Partial<CreateContextPackData> = {},
  ): ReturnType<ContextPacksRepository['create']> =>
    repository.create({ userId, name: `p-${randomUUID()}`, ...extra });
  const item = (
    contextPackId: string,
    content: string,
    extra: { sortOrder?: number; pinned?: boolean; isEnabled?: boolean } = {},
  ): ReturnType<ContextPacksRepository['addItem']> =>
    repository.addItem({ contextPackId, content, ...extra });
  const ids = (rows: { id: string }[]): string[] => rows.map((row) => row.id);

  it('creates packs, owned by the author unless said otherwise, and holds the limit', async () => {
    const userId = randomUUID();
    const first = await make(userId, { tags: ['chat'], ownerUserId: 'boss' });
    expect(first).toMatchObject({ ownerUserId: 'boss', version: 1, tags: ['chat'] });
    const data = (): CreateContextPackData => ({ userId, name: randomUUID() });
    const results = await Promise.all(
      [1, 2, 3].map(async () => repository.createWithinLimit(data(), 2)),
    );

    expect(results.filter((row) => row !== null)).toHaveLength(1);
    expect((await repository.createWithinLimit(data(), null))?.ownerUserId).toBe(userId);
    expect(await repository.countAll({ userId })).toBe(3);
    expect((await repository.findByUserAndTag(userId, 'chat'))?.id).toBe(first.id);
    expect(await repository.findByUserAndTag(userId, 'none')).toBeNull();
  });

  it('adds, edits, reorders and removes items, all or nothing on reorder', async () => {
    const { id } = await make(randomUUID());
    const a = await item(id, 'a', { sortOrder: 0 });
    const b = await item(id, 'b', { sortOrder: 1 });
    expect(a).not.toHaveProperty('embedding');
    expect((await repository.findItemWithContent(id, 'b'))?.id).toBe(b.id);
    expect(await repository.findItemWithContent(id, 'z')).toBeNull();

    await repository.reorderItems(id, [b.id, a.id]);
    expect(ids((await repository.findById(id))?.items ?? [])).toEqual([b.id, a.id]);
    await expect(repository.reorderItems(id, [a.id, 'missing'])).rejects.toThrow('ContextPackItem');
    expect(ids((await repository.findById(id))?.items ?? [])).toEqual([b.id, a.id]);

    const edited = await repository.updateItem(a.id, {
      itemType: 'URL',
      content: null,
      fileId: 'f',
      url: 'u',
      memoryRefId: 'm',
      sortOrder: 9,
      isEnabled: false,
      pinned: true,
      tokenCountEstimate: 12,
    });
    expect(edited).toMatchObject({ content: null, sortOrder: 9, tokenCountEstimate: 12 });
    expect(await repository.updateItem(a.id, {})).toMatchObject({ id: a.id, url: 'u' });
    await repository.removeItem(a.id);
    expect(ids((await repository.findById(id))?.items ?? [])).toEqual([b.id]);
    await expect(repository.removeItem(a.id)).rejects.toThrow('ContextPackItem');
    await expect(repository.updateItem(a.id, { pinned: true })).rejects.toThrow('ContextPackItem');
  });

  it('offers the newest packs with their item counts', async () => {
    const userId = randomUUID();
    const older = await make(userId);
    await item(older.id, 'one');
    await item(older.id, 'two');
    const newer = await make(userId);

    expect(await repository.findChatOptions(userId, 5)).toEqual([
      { id: newer.id, name: newer.name, updatedAt: newer.updatedAt, itemCount: 0 },
      { id: older.id, name: older.name, updatedAt: older.updatedAt, itemCount: 2 },
    ]);
    expect(await repository.findChatOptions(userId, 1)).toHaveLength(1);
  });

  it('gives a chat only the packs that apply, with enabled items pinned first', async () => {
    const userId = randomUUID();
    const everywhere = await make(userId, { pinned: true });
    const threadPack = await make(userId, { scope: ContextPackScope.THREAD, scopeRef: 't' });
    const chosen = await make(userId, { scope: ContextPackScope.PROJECT, scopeRef: 'p' });
    const paused = await make(userId);
    await repository.update(paused.id, { pausedUntil: new Date(Date.now() + HOUR_MS) });
    const disabled = await make(userId);
    await repository.update(disabled.id, { isEnabled: false });
    const stranger = await make(randomUUID());
    const late = await item(everywhere.id, 'late', { sortOrder: 5 });
    const early = await item(everywhere.id, 'early', { sortOrder: 1 });
    const star = await item(everywhere.id, 'star', { sortOrder: 9, pinned: true });
    await item(everywhere.id, 'off', { isEnabled: false });

    const found = await repository.findForChat(
      userId,
      [chosen.id, stranger.id],
      't',
      new Date(),
      10,
    );
    expect(ids(found)).toEqual([everywhere.id, chosen.id, threadPack.id]);
    expect(ids(found[0]?.items ?? [])).toEqual([star.id, early.id, late.id]);
    expect(found[0]?.items[0]).not.toHaveProperty('embedding');
    expect(ids(await repository.findForChat(userId, [], undefined, new Date(), 10))).toEqual([
      everywhere.id,
    ]);
  });

  it('lists with filters, newest first, paged', async () => {
    const userId = randomUUID();
    const match = await make(userId, {
      name: 'Road_Map 50%',
      scope: ContextPackScope.PROJECT,
      scopeRef: 'p1',
      visibility: 'WORKSPACE',
    });
    const other = await make(userId, { name: 'RoadXMap 500' });
    await repository.update(other.id, { isEnabled: false });
    await make(randomUUID(), { name: 'Road_Map 50%' });
    const filters = {
      userId,
      search: 'road_map 50%',
      scope: ContextPackScope.PROJECT,
      scopeRef: 'p1',
      visibility: 'WORKSPACE' as const,
      enabledOnly: true,
    };

    expect(ids(await repository.findAll(filters, 1, 10))).toEqual([match.id]);
    expect(await repository.countAll(filters)).toBe(1);
    expect(await repository.countAll({ userId, search: '', enabledOnly: true })).toBe(1);
    expect(ids(await repository.findAll({ userId }, 1, 1))).toEqual([other.id]);
    expect(ids(await repository.findAll({ userId }, 2, 1))).toEqual([match.id]);
  });

  it('bumps the version on every edit, clears nullable fields and deletes', async () => {
    const { id } = await make(randomUUID(), { color: 'red', icon: 'i' });
    const updated = await repository.update(id, {
      name: 'n',
      description: 'd',
      scope: ContextPackScope.THREAD,
      scopeRef: 't',
      tags: ['k'],
      visibility: 'PUBLIC',
      pinned: true,
      color: null,
      icon: null,
    });
    expect(updated).toMatchObject({ name: 'n', version: 2, color: null, icon: null, tags: ['k'] });
    expect((await repository.update(id, {})).version).toBe(3);
    expect((await repository.delete(id)).id).toBe(id);
    expect(await repository.findById(id)).toBeNull();
    await expect(repository.delete(id)).rejects.toThrow('ContextPack');
    await expect(repository.update(id, { name: 'x' })).rejects.toThrow('ContextPack');
  });

  it('finds packs actively attached to a scope', async () => {
    const userId = randomUUID();
    const pack = await make(userId);
    const detached = await make(userId);
    const scopeRef = randomUUID();
    const attach = (contextPackId: string, isActive: boolean): PromiseLike<unknown> =>
      prisma.orm.public.ContextPackAttachment.create({
        contextPackId,
        scope: ContextPackScope.THREAD,
        scopeRef,
        attachedBy: userId,
        isActive,
      });
    await attach(pack.id, true);
    await attach(detached.id, false);

    expect(
      ids(await repository.findAttachmentsForScope(ContextPackScope.THREAD, scopeRef)),
    ).toEqual([pack.id]);
    expect(await repository.findAttachmentsForScope(undefined, scopeRef)).toEqual([]);
  });

  it('ranks embedded, enabled items of the asked packs', async () => {
    const userId = randomUUID();
    const pack = await make(userId);
    const second = await make(userId);
    const near = await item(pack.id, 'near');
    const far = await item(second.id, 'far');
    const off = await item(pack.id, 'off', { isEnabled: false });
    await item(pack.id, 'unembedded');
    await repository.upsertItemEmbedding(near.id, axis(0));
    await repository.upsertItemEmbedding(far.id, axis(1));
    await repository.upsertItemEmbedding(off.id, axis(0));

    const hits = await repository.cosineSearchItems([pack.id, second.id], axis(0), 10);
    expect(hits).toEqual([
      { itemId: near.id, contextPackId: pack.id, score: 1 },
      { itemId: far.id, contextPackId: second.id, score: 0 },
    ]);
    expect(await repository.cosineSearchItems([], axis(0), 10)).toEqual([]);
  });
});
