import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { ChatShareCreateInput } from '../../../../generated/prisma';
import { specDatabaseUrl } from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { openSpecPrismaService } from '../../../../infrastructure/database/prisma/__tests__/support/spec-prisma-service.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { PublishableSnapshotMessage } from '../../types/chat-shares.types';
import { ChatSharesRepository } from '../chat-shares.repository';

const WHEN = new Date('2030-01-01T00:00:00Z');

describe.skipIf(!specDatabaseUrl)('ChatSharesRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: ChatSharesRepository;

  beforeAll(async () => {
    prisma = await openSpecPrismaService();
    repository = new ChatSharesRepository(prisma);
  });

  afterAll(async () => prisma.onModuleDestroy());

  const input = (extra: Partial<ChatShareCreateInput> = {}): ChatShareCreateInput => ({
    threadId: randomUUID(),
    ownerUserId: 'owner',
    publicShareId: randomUUID(),
    visibility: 'PUBLIC_UNLISTED',
    title: 't',
    messageCount: 2,
    publishedAt: WHEN,
    lastSnapshotAt: WHEN,
    ...extra,
  });
  const snapshot = (sequence: number, assets: number): PublishableSnapshotMessage =>
    ({
      publicMessageId: randomUUID(),
      sequence,
      role: 'ASSISTANT',
      content: `m${String(sequence)}`,
      providerLabel: null,
      modelLabel: 'x',
      answerStopped: false,
      answerTruncated: true,
      originalCreatedAt: WHEN,
      assets: Array.from({ length: assets }, (_, index) => ({
        publicAssetId: randomUUID(),
        storedFileId: `file-${String(sequence)}-${String(index)}`,
        mimeType: 'image/png',
        byteSize: 1,
        altText: null,
        sequence: index,
      })),
    }) as PublishableSnapshotMessage;

  it('replaces a snapshot whole and serves only a readable share', async () => {
    const share = await repository.create(input());
    await repository.replaceSnapshot(share.id, [snapshot(1, 1)], { snapshotVersion: 2 });
    const messages = [snapshot(2, 2), snapshot(1, 0)];
    const updated = await repository.replaceSnapshot(share.id, messages, { snapshotVersion: 3 });

    expect(updated.snapshotVersion).toBe(3);
    const shown = await repository.findPublicByShareId(share.publicShareId);
    expect(shown?.messages.map((row) => [row.content, row.assets.map((a) => a.sequence)])).toEqual([
      ['m1', []],
      ['m2', [0, 1]],
    ]);
    expect((await repository.listStoredAssetFileIds(share.id)).sort()).toEqual([
      'file-2-0',
      'file-2-1',
    ]);
    const assetId = messages[0]?.assets[0]?.publicAssetId ?? '';
    expect(await repository.findPublicAsset(share.publicShareId, assetId)).toEqual({
      storedFileId: 'file-2-0',
      mimeType: 'image/png',
      ownerUserId: 'owner',
    });
    expect(await repository.findPublicAsset(randomUUID(), assetId)).toBeNull();

    expect(await repository.revokeForThread(share.threadId)).toBe(1);
    expect(await repository.revokeForThread(share.threadId)).toBe(0);
    expect(await repository.findPublicByShareId(share.publicShareId)).toBeNull();
    expect(await repository.findPublicAsset(share.publicShareId, assetId)).toBeNull();
    expect(await repository.findByThreadId(share.threadId)).toMatchObject({
      status: 'REVOKED',
      visibility: 'PRIVATE',
    });
  });

  it('keeps the old snapshot when a replacement fails', async () => {
    const share = await repository.create(input());
    await repository.replaceSnapshot(share.id, [snapshot(1, 0)], {});

    await expect(
      repository.replaceSnapshot(share.id, [snapshot(1, 0), snapshot(1, 0)], {}),
    ).rejects.toThrow();
    const shown = await repository.findPublicByShareId(share.publicShareId);
    expect(shown?.messages).toHaveLength(1);
  });

  it('updates and deletes by id', async () => {
    const share = await repository.create(input({ visibility: 'PRIVATE' }));
    expect(await repository.findPublicByShareId(share.publicShareId)).toBeNull();
    expect((await repository.update(share.id, { title: 'new' })).title).toBe('new');
    await repository.deleteById(share.id);
    await expect(repository.deleteById(share.id)).rejects.toThrow('ChatShare');
    await expect(repository.update(share.id, { title: 'x' })).rejects.toThrow('ChatShare');
  });

  it('pages the indexable shares newest first, ties broken by id', async () => {
    const contentLocale = randomUUID();
    const indexed = {
      contentLocale,
      visibility: 'PUBLIC_INDEXED' as const,
      safetyStatus: 'APPROVED' as const,
      indexEligible: true,
    };
    const made = [];
    for (let index = 0; index < 3; index += 1) {
      made.push(await repository.create(input(indexed)));
    }
    await repository.create(input({ ...indexed, safetyStatus: 'PENDING' }));
    await prisma.orm.public.ChatShare.where({ contentLocale }).updateAndCount({ updatedAt: WHEN });
    const expected = made
      .map((row) => row.id)
      .sort()
      .reverse();

    const first = await repository.listIndexable(contentLocale, 2, null);
    expect(first.map((row) => row.id)).toEqual(expected.slice(0, 2));
    const last = first.at(-1);
    const second = await repository.listIndexable(contentLocale, 2, {
      id: last?.id ?? '',
      updatedAt: last?.updatedAt ?? WHEN,
    });
    expect(second.map((row) => row.id)).toEqual(expected.slice(2));
    expect(await repository.countIndexable(contentLocale)).toBe(3);
  });

  it('tracks asset moderation and eligibility', async () => {
    const share = await repository.create(input());
    await repository.replaceSnapshot(share.id, [snapshot(1, 2)], {});
    const pending = await repository.findPendingAssets(share.id);
    expect(pending).toHaveLength(2);
    expect(await repository.allAssetsApproved(share.id)).toBe(false);

    const [first, second] = pending;
    await repository.recordAssetScan(first?.id ?? '', 'APPROVED', null);
    await repository.recordAssetScan(second?.id ?? '', 'REJECTED', 'adult');
    expect(await repository.findPendingAssets(share.id)).toEqual([]);
    expect(await repository.allAssetsApproved(share.id)).toBe(false);
    await repository.recordAssetScan(second?.id ?? '', 'APPROVED', null);
    expect(await repository.allAssetsApproved(share.id)).toBe(true);
    await repository.setEligibility(share.id, true, true);
    expect(await repository.findByThreadId(share.threadId)).toMatchObject({
      adsEligible: true,
      indexEligible: true,
    });
    await expect(repository.setEligibility('missing', true, true)).rejects.toThrow('ChatShare');
    await expect(repository.recordAssetScan('missing', 'APPROVED', null)).rejects.toThrow(
      'ChatShareMessageAsset',
    );
  });
});
