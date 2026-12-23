import { beforeEach, describe, expect, it, vi } from 'vitest';

import { chatRepository } from '@/repositories/chat/chat.repository';
import type { ChatMessage, ChatThread, MessagesListResponse, ThreadsListResponse } from '@/types';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockPatch = vi.fn();
const mockDelete = vi.fn();

vi.mock('@/services/shared/api-client', () => ({
  apiClient: {
    get: (...args: unknown[]) => mockGet(...args),
    post: (...args: unknown[]) => mockPost(...args),
    patch: (...args: unknown[]) => mockPatch(...args),
    delete: (...args: unknown[]) => mockDelete(...args),
  },
}));

const mockThread: ChatThread = {
  id: 'thread-1',
  userId: 'user-1',
  title: 'Test Thread',
  routingMode: 'MANUAL' as ChatThread['routingMode'],
  lastProvider: null,
  lastModel: null,
  preferredProvider: null,
  preferredModel: null,
  contextPackIds: [],
  isPinned: false,
  isArchived: false,
  systemPrompt: null,
  temperature: 0.7,
  maxTokens: null,
  judgeEnabled: false,
  judgeModel: null,
  criticEnabled: false,
  criticModel: null,
  qualityThreshold: null,
  maxReRouteAttempts: null,
  useMemory: true,
  useContext: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const mockMessage: ChatMessage = {
  id: 'msg-1',
  threadId: 'thread-1',
  role: 'USER' as ChatMessage['role'],
  content: 'Hello',
  provider: null,
  model: null,
  routingMode: null,
  routerModel: null,
  usedFallback: false,
  inputTokens: null,
  outputTokens: null,
  feedback: null,
  latencyMs: null,
  metadata: null,
  createdAt: '2026-01-01T00:00:00Z',
};

describe('chatRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------- createThread ----------

  describe('createThread', () => {
    it('posts to /chat-threads and returns the thread', async () => {
      mockPost.mockResolvedValueOnce({ data: mockThread, status: 201 });

      const result = await chatRepository.createThread({ title: 'Test Thread' });

      expect(mockPost).toHaveBeenCalledWith('/chat-threads', {
        title: 'Test Thread',
      });
      expect(result).toEqual(mockThread);
    });

    it('propagates errors from apiClient', async () => {
      mockPost.mockRejectedValueOnce(new Error('Server error'));

      await expect(chatRepository.createThread({ title: 'Fail' })).rejects.toThrow('Server error');
    });
  });

  // ---------- getThreads ----------

  describe('getThreads', () => {
    it('gets /chat-threads and returns the list response', async () => {
      const listResponse: ThreadsListResponse = {
        data: [mockThread],
        meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
      };
      mockGet.mockResolvedValueOnce({ data: listResponse, status: 200 });

      const result = await chatRepository.getThreads();

      expect(mockGet).toHaveBeenCalledWith('/chat-threads', undefined);
      expect(result).toEqual(listResponse);
    });

    it('passes query params when provided', async () => {
      const listResponse: ThreadsListResponse = {
        data: [],
        meta: { total: 0, page: 1, limit: 10, totalPages: 0 },
      };
      mockGet.mockResolvedValueOnce({ data: listResponse, status: 200 });

      await chatRepository.getThreads({ page: '1', limit: '10' });

      expect(mockGet).toHaveBeenCalledWith('/chat-threads', {
        page: '1',
        limit: '10',
      });
    });
  });

  // ---------- getThread ----------

  describe('getThread', () => {
    it('gets /chat-threads/:id and returns the thread', async () => {
      mockGet.mockResolvedValueOnce({ data: mockThread, status: 200 });

      const result = await chatRepository.getThread('thread-1');

      expect(mockGet).toHaveBeenCalledWith('/chat-threads/thread-1');
      expect(result).toEqual(mockThread);
    });

    it('propagates errors from apiClient', async () => {
      mockGet.mockRejectedValueOnce(new Error('Not found'));

      await expect(chatRepository.getThread('bad-id')).rejects.toThrow('Not found');
    });
  });

  // ---------- createMessage ----------

  describe('createMessage', () => {
    it('posts to /chat-messages with threadId and content', async () => {
      mockPost.mockResolvedValueOnce({ data: mockMessage, status: 201 });

      const result = await chatRepository.createMessage({
        threadId: 'thread-1',
        content: 'Hello',
      });

      // The web client can draw the connect and approval cards, so it says so on every send.
      expect(mockPost).toHaveBeenCalledWith('/chat-messages', {
        threadId: 'thread-1',
        content: 'Hello',
        platformCards: true,
      });
      expect(result).toEqual(mockMessage);
    });

    it('propagates errors from apiClient', async () => {
      mockPost.mockRejectedValueOnce(new Error('Send failed'));

      await expect(
        chatRepository.createMessage({
          threadId: 'thread-1',
          content: 'Hello',
        }),
      ).rejects.toThrow('Send failed');
    });
  });

  describe('editMessage', () => {
    it('posts the new content alone when no save mode is given', async () => {
      mockPost.mockResolvedValueOnce({ data: mockMessage, status: 201 });

      await chatRepository.editMessage('m-1', 'new text');

      expect(mockPost).toHaveBeenCalledWith('/chat-messages/m-1/edit', { content: 'new text' });
    });

    it('carries the save mode when one is given (ADR-168)', async () => {
      mockPost.mockResolvedValueOnce({ data: mockMessage, status: 201 });

      await chatRepository.editMessage('m-1', 'new text', 'AUTO');

      expect(mockPost).toHaveBeenCalledWith('/chat-messages/m-1/edit', {
        content: 'new text',
        contextSaveMode: 'AUTO',
      });
    });
  });

  // ---------- context save proposals (ADR-168) ----------

  describe('confirmContextSave / dismissContextSave', () => {
    it('posts the edited proposal to the confirm route', async () => {
      mockPost.mockResolvedValueOnce({ data: { status: 'SAVED' }, status: 201 });
      const request = {
        memory: { type: 'PREFERENCE' as const, text: 'Likes tea' },
        pack: { packId: null, newPackName: 'Drinks', content: 'Likes tea' },
      };

      const result = await chatRepository.confirmContextSave('m-1', request);

      expect(mockPost).toHaveBeenCalledWith('/chat-messages/m-1/context-save/confirm', request);
      expect(result).toEqual({ status: 'SAVED' });
    });

    it('posts an empty body to the dismiss route', async () => {
      mockPost.mockResolvedValueOnce({ data: { status: 'DISMISSED' }, status: 201 });

      await chatRepository.dismissContextSave('m-1');

      expect(mockPost).toHaveBeenCalledWith('/chat-messages/m-1/context-save/dismiss', {});
    });

    it('propagates a refused confirm', async () => {
      mockPost.mockRejectedValueOnce(new Error('not pending'));

      await expect(
        chatRepository.confirmContextSave('m-1', { memory: null, pack: null }),
      ).rejects.toThrow('not pending');
    });
  });

  // ---------- getMessages ----------

  describe('getMessages', () => {
    it('gets /chat-messages/thread/:threadId and returns messages', async () => {
      const messagesResponse: MessagesListResponse = {
        data: [mockMessage],
        meta: { total: 1, limit: 50, nextBefore: null },
      };
      mockGet.mockResolvedValueOnce({ data: messagesResponse, status: 200 });

      const result = await chatRepository.getMessages('thread-1');

      expect(mockGet).toHaveBeenCalledWith('/chat-messages/thread/thread-1', undefined);
      expect(result).toEqual(messagesResponse);
    });

    it('passes query params when provided', async () => {
      const messagesResponse: MessagesListResponse = {
        data: [],
        meta: { total: 0, limit: 20, nextBefore: null },
      };
      mockGet.mockResolvedValueOnce({ data: messagesResponse, status: 200 });

      await chatRepository.getMessages('thread-1', { before: 'msg-cursor' });

      expect(mockGet).toHaveBeenCalledWith('/chat-messages/thread/thread-1', {
        before: 'msg-cursor',
      });
    });
  });

  // ---------- getMessagesPaginated ----------

  describe('getMessagesPaginated', () => {
    it('omits the before param entirely when undefined, rather than sending it as a literal string', async () => {
      // The server's cursor DTO treats `before` as absent-or-a-real-id;
      // sending the string "undefined" would fail its schema.
      const messagesResponse: MessagesListResponse = {
        data: [mockMessage],
        meta: { total: 1, limit: 50, nextBefore: null },
      };
      mockGet.mockResolvedValueOnce({ data: messagesResponse, status: 200 });

      await chatRepository.getMessagesPaginated('thread-1', undefined, 50);

      expect(mockGet).toHaveBeenCalledWith(
        '/chat-messages/thread/thread-1',
        { limit: '50' },
        { signal: undefined },
      );
    });

    it('forwards a given cursor as the before param', async () => {
      const messagesResponse: MessagesListResponse = {
        data: [],
        meta: { total: 1, limit: 50, nextBefore: null },
      };
      mockGet.mockResolvedValueOnce({ data: messagesResponse, status: 200 });

      await chatRepository.getMessagesPaginated('thread-1', 'msg-cursor', 50);

      expect(mockGet).toHaveBeenCalledWith(
        '/chat-messages/thread/thread-1',
        { before: 'msg-cursor', limit: '50' },
        { signal: undefined },
      );
    });
  });

  // ---------- updateThread ----------

  describe('updateThread', () => {
    it('patches /chat-threads/:id and returns the updated thread', async () => {
      const updated = { ...mockThread, title: 'Updated' };
      mockPatch.mockResolvedValueOnce({ data: updated, status: 200 });

      const result = await chatRepository.updateThread('thread-1', {
        title: 'Updated',
      });

      expect(mockPatch).toHaveBeenCalledWith('/chat-threads/thread-1', {
        title: 'Updated',
      });
      expect(result).toEqual(updated);
    });
  });

  // ---------- deleteThread ----------

  describe('deleteThread', () => {
    it('deletes /chat-threads/:id', async () => {
      mockDelete.mockResolvedValueOnce({ data: undefined, status: 204 });

      await chatRepository.deleteThread('thread-1');

      expect(mockDelete).toHaveBeenCalledWith('/chat-threads/thread-1');
    });

    it('propagates errors from apiClient', async () => {
      mockDelete.mockRejectedValueOnce(new Error('Delete failed'));

      await expect(chatRepository.deleteThread('thread-1')).rejects.toThrow('Delete failed');
    });
  });
});
