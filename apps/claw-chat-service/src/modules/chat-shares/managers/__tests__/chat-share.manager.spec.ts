import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { EntityNotFoundException } from '../../../../common/errors';
import { ChatShareManager } from '../chat-share.manager';
import type { ChatShareEventsService } from '../../services/chat-share-events.service';
import { type ImageSafetyScannerService } from '../../services/image-safety-scanner.service';
import { type ShareAssetPublisherService } from '../../services/share-asset-publisher.service';
import { ChatShareMapperService } from '../../services/chat-share-mapper.service';
import type { ChatMessagesRepository } from '../../../chat-messages/repositories/chat-messages.repository';
import type { ChatSharesRepository } from '../../repositories/chat-shares.repository';
import type { ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import {
  type ChatMessage,
  ChatShareSafetyStatus,
  ChatShareStatus,
  ChatShareVisibility,
  MessageRole,
} from '../../../../generated/prisma';

const SUBSTANTIAL = 'A detailed paragraph about configuring production infrastructure. '.repeat(4);

function makeMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'msg-1',
    threadId: 'thread-1',
    role: MessageRole.USER,
    content: SUBSTANTIAL,
    provider: 'anthropic',
    model: 'claude-sonnet-4',
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: null,
    outputTokens: null,
    estimatedCost: null,
    latencyMs: null,
    feedback: null,
    metadata: null,
    createdAt: new Date('2026-07-01T10:00:00.000Z'),
    ...overrides,
  } as ChatMessage;
}

function fourMessages(): ChatMessage[] {
  return [
    makeMessage({ id: 'm1', role: MessageRole.USER }),
    makeMessage({ id: 'm2', role: MessageRole.ASSISTANT }),
    makeMessage({ id: 'm3', role: MessageRole.USER }),
    makeMessage({ id: 'm4', role: MessageRole.ASSISTANT }),
  ];
}

function makeShare(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'share-1',
    threadId: 'thread-1',
    ownerUserId: 'user-1',
    publicShareId: 'AbCdEfGhIjKlMnOpQrStUv',
    status: ChatShareStatus.ACTIVE,
    visibility: ChatShareVisibility.PUBLIC_INDEXED,
    safetyStatus: ChatShareSafetyStatus.APPROVED,
    snapshotVersion: 1,
    title: 'Setup',
    description: null,
    messageCount: 4,
    adsEligible: true,
    indexEligible: true,
    contentLocale: 'en',
    publishedAt: new Date('2026-07-01T10:00:00.000Z'),
    lastSnapshotAt: new Date('2026-07-01T10:00:00.000Z'),
    revokedAt: null,
    createdAt: new Date('2026-07-01T10:00:00.000Z'),
    updatedAt: new Date('2026-07-01T10:00:00.000Z'),
    ...overrides,
  };
}

type SharesRepoMock = {
  findByThreadId: Mock;
  create: Mock;
  update: Mock;
  replaceSnapshot: Mock;
  deleteById: Mock;
  listIndexable: Mock;
  revokeForThread: Mock;
  findPublicByShareId: Mock;
  listStoredAssetFileIds: Mock;
};

type EventsMock = {
  published: Mock;
  updated: Mock;
  visibilityChanged: Mock;
  revoked: Mock;
  urlRegenerated: Mock;
  safetyRejected: Mock;
};

describe('ChatShareManager', () => {
  let shares: SharesRepoMock;
  let threads: { findById: Mock };
  let messages: { findAllByThreadIdAscending: Mock };
  let events: EventsMock;
  let shareAssets: { attachCopies: Mock; releaseCopies: Mock };
  let manager: ChatShareManager;

  beforeEach(() => {
    events = {
      published: vi.fn(),
      updated: vi.fn(),
      visibilityChanged: vi.fn(),
      revoked: vi.fn(),
      urlRegenerated: vi.fn(),
      safetyRejected: vi.fn(),
    };
    shares = {
      findByThreadId: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockImplementation(async (data: Record<string, unknown>) => makeShare(data)),
      update: vi
        .fn()
        .mockImplementation(async (_id: string, data: Record<string, unknown>) => makeShare(data)),
      replaceSnapshot: vi.fn().mockImplementation(async (_id, _msgs, data) => makeShare(data)),
      deleteById: vi.fn(),
      listIndexable: vi.fn(),
      revokeForThread: vi.fn(),
      findPublicByShareId: vi.fn(),
      listStoredAssetFileIds: vi.fn().mockResolvedValue([]),
    };
    threads = {
      findById: vi.fn().mockResolvedValue({ id: 'thread-1', userId: 'user-1', title: 'Setup' }),
    };
    messages = {
      findAllByThreadIdAscending: vi.fn().mockResolvedValue(fourMessages()),
    };
    // No thread in these fixtures carries images, so the publisher passes the
    // messages through untouched. Asset copying has its own spec.
    shareAssets = {
      attachCopies: vi.fn(async (copied: unknown) => copied),
      releaseCopies: vi.fn(async () => {}),
    };
    vi.spyOn(AppConfig, 'get').mockReturnValue({
      PUBLIC_SITE_URL: 'https://claw.local',
    } as ReturnType<typeof AppConfig.get>);

    manager = new ChatShareManager(
      shares as unknown as ChatSharesRepository,
      threads as unknown as ChatThreadsRepository,
      messages as unknown as ChatMessagesRepository,
      new ChatShareMapperService(),
      events as unknown as ChatShareEventsService,
      shareAssets as unknown as ShareAssetPublisherService,
      // Moderation is fire-and-forget after publish; these tests assert the
      // publish itself, so a no-op scanner keeps them focused on that.
      { scanShare: vi.fn(async () => {}) } as unknown as ImageSafetyScannerService,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('ownership', () => {
    it("reports another user's thread as not found, not forbidden", async () => {
      // FORBIDDEN would confirm the thread id exists, turning this into an
      // oracle for enumerating other people's conversations.
      threads.findById.mockResolvedValue({ id: 'thread-1', userId: 'someone-else', title: 'x' });

      await expect(
        manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: false }),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('refuses to publish a thread that does not exist', async () => {
      threads.findById.mockResolvedValue(null);

      await expect(
        manager.publish({ threadId: 'nope', userId: 'user-1', allowIndexing: false }),
      ).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('publish', () => {
    it('mints a cryptographic identifier and builds the canonical URL from config', async () => {
      const view = await manager.publish({
        threadId: 'thread-1',
        userId: 'user-1',
        allowIndexing: true,
      });

      expect(view.publicShareId).toMatch(/^[A-Za-z0-9_-]{22}$/);
      // Origin from configuration, never a request header — a spoofed
      // X-Forwarded-Host must not become a canonical URL.
      expect(view.publicUrl).toBe(`https://claw.local/en/share/chat/${view.publicShareId}`);
    });

    it('closes the link when the thread was deleted while it was being published', async () => {
      threads.findById
        .mockResolvedValueOnce({ id: 'thread-1', userId: 'user-1', title: 'Setup' })
        .mockResolvedValue(null);
      shares.listStoredAssetFileIds.mockResolvedValueOnce([]).mockResolvedValue(['copy-1']);

      await expect(
        manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: false }),
      ).rejects.toThrow(EntityNotFoundException);
      expect(shares.revokeForThread).toHaveBeenCalledWith('thread-1');
      expect(shareAssets.releaseCopies).toHaveBeenCalledWith(['copy-1']);
      expect(events.published).not.toHaveBeenCalled();
    });

    it('is idempotent for an already-active share', async () => {
      // A double-submit must not leave a customer with two live public URLs
      // for one conversation.
      shares.findByThreadId.mockResolvedValue(makeShare());

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });

      expect(shares.create).not.toHaveBeenCalled();
      expect(shares.replaceSnapshot).not.toHaveBeenCalled();
    });

    it('issues a NEW identifier when re-publishing a revoked share', async () => {
      // Reusing the old one would make a URL somebody already has resolve to
      // content again after the owner deliberately killed it.
      const revoked = makeShare({
        status: ChatShareStatus.REVOKED,
        publicShareId: 'OldIdentifier12345678x',
      });
      shares.findByThreadId.mockResolvedValue(revoked);

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: false });

      const updateArgs = shares.update.mock.calls[0]?.[1] as {
        publicShareId: string;
        status: string;
      };
      expect(updateArgs.publicShareId).not.toBe('OldIdentifier12345678x');
      expect(updateArgs.status).toBe(ChatShareStatus.ACTIVE);
    });

    it('refuses to publish a thread with nothing publishable in it', async () => {
      messages.findAllByThreadIdAscending.mockResolvedValue([
        makeMessage({ role: MessageRole.SYSTEM }),
      ]);

      await expect(
        manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: false }),
      ).rejects.toMatchObject({ code: 'EMPTY_THREAD' });
    });

    it('grants indexing only when the snapshot also passes the safety scan', async () => {
      // The owner asking is necessary but not sufficient. A conversation with
      // an apparent credential in it stays unlisted.
      messages.findAllByThreadIdAscending.mockResolvedValue([
        makeMessage({ id: 'm1', content: `${SUBSTANTIAL} sk-${'a'.repeat(40)}` }),
        makeMessage({ id: 'm2', role: MessageRole.ASSISTANT }),
        makeMessage({ id: 'm3' }),
        makeMessage({ id: 'm4', role: MessageRole.ASSISTANT }),
      ]);

      const view = await manager.publish({
        threadId: 'thread-1',
        userId: 'user-1',
        allowIndexing: true,
      });

      expect(view.visibility).toBe(ChatShareVisibility.PUBLIC_UNLISTED);
      expect(view.adsEligible).toBe(false);
    });

    it('leaves a thin conversation unlisted and ad-ineligible', async () => {
      messages.findAllByThreadIdAscending.mockResolvedValue([
        makeMessage({ id: 'm1', content: 'hi' }),
        makeMessage({ id: 'm2', role: MessageRole.ASSISTANT, content: 'hello' }),
      ]);

      const view = await manager.publish({
        threadId: 'thread-1',
        userId: 'user-1',
        allowIndexing: true,
      });

      expect(view.visibility).toBe(ChatShareVisibility.PUBLIC_UNLISTED);
      expect(view.adsEligible).toBe(false);
    });

    it('stays unlisted when the owner did not ask for indexing', async () => {
      const view = await manager.publish({
        threadId: 'thread-1',
        userId: 'user-1',
        allowIndexing: false,
      });

      expect(view.visibility).toBe(ChatShareVisibility.PUBLIC_UNLISTED);
    });
  });

  describe('refresh', () => {
    it('bumps the snapshot version', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare({ snapshotVersion: 3 }));

      await manager.refresh('thread-1', 'user-1');

      const data = shares.replaceSnapshot.mock.calls[0]?.[2] as { snapshotVersion: number };
      expect(data.snapshotVersion).toBe(4);
    });

    it('replaces the whole message set in one call', async () => {
      // Delete-then-insert inside one transaction is what stops a reader
      // seeing a transcript mixing two versions of the conversation.
      shares.findByThreadId.mockResolvedValue(makeShare());

      await manager.refresh('thread-1', 'user-1');

      expect(shares.replaceSnapshot).toHaveBeenCalledTimes(1);
    });

    it('drops an indexed share out of the index when a refresh introduces a secret', async () => {
      // The share does not stay indexed on the strength of its earlier state.
      shares.findByThreadId.mockResolvedValue(
        makeShare({ visibility: ChatShareVisibility.PUBLIC_INDEXED }),
      );
      messages.findAllByThreadIdAscending.mockResolvedValue([
        makeMessage({ id: 'm1', content: `${SUBSTANTIAL} AKIAIOSFODNN7EXAMPLE` }),
        makeMessage({ id: 'm2', role: MessageRole.ASSISTANT }),
        makeMessage({ id: 'm3' }),
        makeMessage({ id: 'm4', role: MessageRole.ASSISTANT }),
      ]);

      await manager.refresh('thread-1', 'user-1');

      const data = shares.replaceSnapshot.mock.calls[0]?.[2] as { visibility: string };
      expect(data.visibility).toBe(ChatShareVisibility.PUBLIC_UNLISTED);
    });

    it('refuses to refresh a revoked share', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare({ status: ChatShareStatus.REVOKED }));

      await expect(manager.refresh('thread-1', 'user-1')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('regenerateUrl', () => {
    it('replaces the identifier, killing the old URL', async () => {
      shares.findByThreadId.mockResolvedValue(
        makeShare({ publicShareId: 'OldOne12345678901234x' }),
      );

      const view = await manager.regenerateUrl('thread-1', 'user-1');

      expect(view.publicShareId).not.toBe('OldOne12345678901234x');
      expect(view.publicShareId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    });
  });

  describe('revoke', () => {
    it('revokes rather than deletes, permanently spending the identifier', async () => {
      // Deleting would free the id to be reissued and later resolve to
      // different content.
      shares.findByThreadId.mockResolvedValue(makeShare());

      await manager.revoke('thread-1', 'user-1');

      expect(shares.deleteById).not.toHaveBeenCalled();
      expect(shares.update).toHaveBeenCalledWith(
        'share-1',
        expect.objectContaining({
          status: ChatShareStatus.REVOKED,
          visibility: ChatShareVisibility.PRIVATE,
          adsEligible: false,
        }),
      );
    });

    it('refuses to revoke twice', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare({ status: ChatShareStatus.REVOKED }));

      await expect(manager.revoke('thread-1', 'user-1')).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('getForOwner', () => {
    it('returns null when the thread was never shared', async () => {
      await expect(manager.getForOwner('thread-1', 'user-1')).resolves.toBeNull();
    });

    it('flags unpublished messages so the UI can offer a refresh', async () => {
      // The private thread has moved on since the snapshot was taken. Without
      // this the owner would wonder why their newest message is missing.
      shares.findByThreadId.mockResolvedValue(makeShare({ messageCount: 4 }));
      messages.findAllByThreadIdAscending.mockResolvedValue([
        ...fourMessages(),
        makeMessage({ id: 'm5' }),
      ]);

      const view = await manager.getForOwner('thread-1', 'user-1');

      expect(view?.hasUnpublishedMessages).toBe(true);
    });

    it('reports no unpublished messages when the snapshot is current', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare({ messageCount: 4 }));

      const view = await manager.getForOwner('thread-1', 'user-1');

      expect(view?.hasUnpublishedMessages).toBe(false);
    });

    it('counts only what a share can hold, so a failed reply or tool row never asks for an update', async () => {
      const notPublishable = [
        makeMessage({ id: 'm5', role: MessageRole.ASSISTANT, metadata: { error: true } }),
        makeMessage({ id: 'm6', role: MessageRole.ASSISTANT, content: ' ' }),
        makeMessage({ id: 'm7', role: MessageRole.TOOL }),
      ];
      messages.findAllByThreadIdAscending.mockResolvedValue([...fourMessages(), ...notPublishable]);
      shares.findByThreadId.mockResolvedValue(makeShare({ messageCount: 4 }));

      const view = await manager.refresh('thread-1', 'user-1');

      expect(view.messageCount).toBe(4);
      expect(view.hasUnpublishedMessages).toBe(false);
    });

    /**
     * The row survives revocation so a later re-publish can reuse it. Returning
     * it here made the share dialog render the published state — live public
     * link, "Stop sharing", a version number — for a conversation that was in
     * fact private, and every button in that state then acted on a share the
     * rest of the backend considered gone.
     */
    it('reports a revoked share as not shared', async () => {
      shares.findByThreadId.mockResolvedValue(
        makeShare({ status: ChatShareStatus.REVOKED, visibility: ChatShareVisibility.PRIVATE }),
      );

      await expect(manager.getForOwner('thread-1', 'user-1')).resolves.toBeNull();
    });
  });

  describe('domain events', () => {
    it('emits published with state but never the public identifier', async () => {
      // The identifier is a bearer credential for the public page. The bus and
      // the audit collection both outlive a revocation, so it must not be there.
      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });

      expect(events.published).toHaveBeenCalledTimes(1);
      const [identity, state] = events.published.mock.calls[0] as [
        Record<string, unknown>,
        Record<string, unknown>,
      ];
      expect(identity).toEqual({ shareId: 'share-1', threadId: 'thread-1', userId: 'user-1' });
      expect(state).toMatchObject({ snapshotVersion: 1, messageCount: 4 });
      expect(JSON.stringify({ identity, state })).not.toContain('publicShareId');
    });

    it('does not emit a publish event when the request was a no-op', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare());

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });

      expect(events.published).not.toHaveBeenCalled();
    });

    it('emits safetyRejected only when indexing was actually requested', async () => {
      messages.findAllByThreadIdAscending.mockResolvedValue([
        makeMessage({ id: 'm1', content: `${SUBSTANTIAL} sk-${'a'.repeat(40)}` }),
        makeMessage({ id: 'm2', role: MessageRole.ASSISTANT }),
        makeMessage({ id: 'm3' }),
        makeMessage({ id: 'm4', role: MessageRole.ASSISTANT }),
      ]);

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: false });
      expect(events.safetyRejected).not.toHaveBeenCalled();

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });
      expect(events.safetyRejected).toHaveBeenCalledTimes(1);
    });

    it('carries reason codes, never the matched secret, in safetyRejected', async () => {
      const secret = `sk-${'a'.repeat(40)}`;
      messages.findAllByThreadIdAscending.mockResolvedValue([
        makeMessage({ id: 'm1', content: `${SUBSTANTIAL} ${secret}` }),
        makeMessage({ id: 'm2', role: MessageRole.ASSISTANT }),
        makeMessage({ id: 'm3' }),
        makeMessage({ id: 'm4', role: MessageRole.ASSISTANT }),
      ]);

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });

      const [, reasons] = events.safetyRejected.mock.calls[0] as [unknown, string[]];
      expect(reasons).toContain('POSSIBLE_SECRET');
      expect(JSON.stringify(reasons)).not.toContain(secret);
    });

    it('emits updated on refresh with the new snapshot version', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare({ snapshotVersion: 3 }));

      await manager.refresh('thread-1', 'user-1');

      const [, state] = events.updated.mock.calls[0] as [unknown, { snapshotVersion: number }];
      expect(state.snapshotVersion).toBe(4);
    });

    it('emits the visibility transition, old and new', async () => {
      shares.findByThreadId.mockResolvedValue(
        makeShare({ visibility: ChatShareVisibility.PUBLIC_UNLISTED }),
      );

      await manager.updateVisibility({
        threadId: 'thread-1',
        userId: 'user-1',
        allowIndexing: true,
      });

      expect(events.visibilityChanged).toHaveBeenCalledWith(
        { shareId: 'share-1', threadId: 'thread-1', userId: 'user-1' },
        {
          previousVisibility: ChatShareVisibility.PUBLIC_UNLISTED,
          visibility: ChatShareVisibility.PUBLIC_INDEXED,
        },
      );
    });

    it('emits revoked with what the share used to be', async () => {
      shares.findByThreadId.mockResolvedValue(
        makeShare({ visibility: ChatShareVisibility.PUBLIC_INDEXED }),
      );

      await manager.revoke('thread-1', 'user-1');

      expect(events.revoked).toHaveBeenCalledWith(
        { shareId: 'share-1', threadId: 'thread-1', userId: 'user-1' },
        ChatShareVisibility.PUBLIC_INDEXED,
      );
    });

    it('emits urlRegenerated', async () => {
      shares.findByThreadId.mockResolvedValue(makeShare());

      await manager.regenerateUrl('thread-1', 'user-1');

      expect(events.urlRegenerated).toHaveBeenCalledTimes(1);
    });
  });

  describe('images and inventory eligibility', () => {
    // evaluateSnapshotSafety reads message text and nothing else, so a snapshot
    // carrying images has not been fully scanned. The share still publishes —
    // the gate protects ClawAI's ad and index surfaces, not the user's ability
    // to share their own picture. See ADR-075.
    const messageWithImage = {
      id: 'm1',
      threadId: 'thread-1',
      role: 'USER',
      content: 'Here is the screenshot you asked for, with plenty of surrounding prose.',
      provider: null,
      model: null,
      createdAt: new Date('2026-08-01T10:00:00.000Z'),
      metadata: { fileIds: ['file-1'] },
    };

    it('withholds ads and indexing while a snapshot carries images', async () => {
      messages.findAllByThreadIdAscending.mockResolvedValue([messageWithImage]);
      shares.findByThreadId.mockResolvedValue(null);
      shares.create.mockImplementation(async (data: Record<string, unknown>) => ({
        ...data,
        id: 'share-1',
        snapshotVersion: 1,
      }));

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });

      const created = shares.create.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(created['adsEligible']).toBe(false);
      expect(created['indexEligible']).toBe(false);
    });

    it('still publishes the share, and copies the image into it', async () => {
      messages.findAllByThreadIdAscending.mockResolvedValue([messageWithImage]);
      shares.findByThreadId.mockResolvedValue(null);
      shares.create.mockImplementation(async (data: Record<string, unknown>) => ({
        ...data,
        id: 'share-1',
        snapshotVersion: 1,
      }));

      await manager.publish({ threadId: 'thread-1', userId: 'user-1', allowIndexing: true });

      expect(shares.replaceSnapshot).toHaveBeenCalled();
      const publishable = shareAssets.attachCopies.mock.calls[0]?.[0] as Array<{
        assetSources: unknown[];
      }>;
      expect(publishable[0]?.assetSources).toHaveLength(1);
      expect(shareAssets.attachCopies.mock.calls[0]?.[1]).toBe('user-1');
    });
  });
});
