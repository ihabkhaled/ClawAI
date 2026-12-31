// B1 (2026-12-31): deleting a chat left its public link readable, with no way to revoke it. Driven over HTTP
// through the real thread and public-share controllers, services and share repository; only the rows are a fake.

import { type AddressInfo } from 'node:net';
import { type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ChatShareSafetyStatus,
  ChatShareStatus,
  ChatShareVisibility,
} from '../../../../generated/prisma';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { ChatMessagesRepository } from '../../../chat-messages/repositories/chat-messages.repository';
import { DailyLimitService } from '../../../chat-messages/services/daily-limit.service';
import { ChatThreadsController } from '../../../chat-threads/controllers/chat-threads.controller';
import { ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import { ChatThreadsService } from '../../../chat-threads/services/chat-threads.service';
import { ShareAssetAdapter } from '../../adapters/share-asset.adapter';
import { ShareOwnerClient } from '../../clients/share-owner.client';
import { PublicChatSharesController } from '../../controllers/public-chat-shares.controller';
import { ChatSharesRepository } from '../../repositories/chat-shares.repository';
import { ChatShareEventsService } from '../chat-share-events.service';
import { ChatShareMapperService } from '../chat-share-mapper.service';
import { PublicChatShareService } from '../public-chat-share.service';
import { ShareAssetPublisherService } from '../share-asset-publisher.service';
import { ThreadShareRevocationService } from '../thread-share-revocation.service';

const PUBLIC_ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const NOW = new Date('2026-12-31T10:00:00.000Z');

describe('deleting a chat ends its public link', () => {
  let app: NestExpressApplication;
  let baseUrl = '';
  let userId = 'user-1';
  let share: Record<string, unknown>;
  let threadGone = false;
  const deleteCopy = vi.fn(async () => undefined);
  const publish = vi.fn(async () => undefined);
  const deleteThread = vi.fn(async () => {
    threadGone = true;
    return { id: 'thread-1' };
  });
  const updateMany = vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
    Object.assign(share, data);
    return { count: 1 };
  });

  // The public read asks for an ACTIVE share, the owner's read for the share in any state.
  const findShare = vi.fn(async ({ where }: { where: { status?: string } }) =>
    where.status === undefined || share['status'] === where.status ? share : null,
  );

  beforeEach(async () => {
    vi.clearAllMocks();
    userId = 'user-1';
    threadGone = false;
    share = {
      id: 'share-1',
      threadId: 'thread-1',
      ownerUserId: 'user-1',
      publicShareId: PUBLIC_ID,
      status: ChatShareStatus.ACTIVE,
      visibility: ChatShareVisibility.PUBLIC_UNLISTED,
      safetyStatus: ChatShareSafetyStatus.APPROVED,
      snapshotVersion: 1,
      title: 'Setup',
      description: null,
      messageCount: 0,
      adsEligible: false,
      indexEligible: false,
      contentLocale: 'en',
      publishedAt: NOW,
      lastSnapshotAt: NOW,
      updatedAt: NOW,
      messages: [],
    };
    const prisma = prismaDouble({
      chatShare: {
        findUnique: findShare,
        findFirst: findShare,
        updateMany,
      },
      chatShareMessageAsset: { findMany: vi.fn(async () => [{ storedFileId: 'copy-1' }]) },
    });
    const moduleRef = await Test.createTestingModule({
      controllers: [ChatThreadsController, PublicChatSharesController],
      providers: [
        ChatThreadsService,
        ThreadShareRevocationService,
        ChatSharesRepository,
        ShareAssetPublisherService,
        ChatShareEventsService,
        ChatShareMapperService,
        PublicChatShareService,
        { provide: PrismaService, useValue: prisma },
        { provide: ShareAssetAdapter, useValue: { deleteCopy } },
        { provide: ShareOwnerClient, useValue: { blockedAmong: vi.fn(async () => new Set()) } },
        { provide: RabbitMQService, useValue: { publish } },
        { provide: DailyLimitService, useValue: {} },
        { provide: ChatMessagesRepository, useValue: { deleteByThreadId: vi.fn() } },
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: vi.fn(async () => (threadGone ? null : { id: 'thread-1', userId: 'user-1' })),
            delete: deleteThread,
          },
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.use((request: object, _response: unknown, next: () => void) => {
      Reflect.set(request, 'user', { id: userId });
      next();
    });
    await app.listen(0, '127.0.0.1');
    baseUrl = `http://127.0.0.1:${String((app.getHttpServer() as { address: () => AddressInfo }).address().port)}`;
  });

  afterEach(async () => {
    await app.close();
  });

  const openPublic = async (): Promise<number> =>
    (await fetch(`${baseUrl}/public/chat-shares/${PUBLIC_ID}`)).status;
  const deleteChat = async (): Promise<number> =>
    (await fetch(`${baseUrl}/chat-threads/thread-1`, { method: 'DELETE' })).status;

  it('answers 404 on the public link, removes the picture copies and records the revocation', async () => {
    expect(await openPublic()).toBe(200);

    expect(await deleteChat()).toBeLessThan(300);

    expect(await openPublic()).toBe(404);
    expect(share['visibility']).toBe(ChatShareVisibility.PRIVATE);
    expect(deleteCopy).toHaveBeenCalledWith('copy-1');
    expect(publish).toHaveBeenCalledWith(
      EventPattern.CHAT_SHARE_REVOKED,
      expect.objectContaining({ shareId: 'share-1', threadId: 'thread-1', userId: 'user-1' }),
    );
  });

  it('leaves the link of a chat somebody else tried to delete', async () => {
    userId = 'user-2';
    expect(await deleteChat()).toBe(403);
    expect(await openPublic()).toBe(200);
  });

  it('keeps the chat when its link could not be closed, so the owner can try again', async () => {
    updateMany.mockRejectedValueOnce(new Error('database down'));
    expect(await deleteChat()).toBe(500);
    expect(deleteThread).not.toHaveBeenCalled();
  });

  it('says nothing about a link that was already closed', async () => {
    share['status'] = ChatShareStatus.REVOKED;
    expect(await deleteChat()).toBeLessThan(300);
    expect(updateMany).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });
});
