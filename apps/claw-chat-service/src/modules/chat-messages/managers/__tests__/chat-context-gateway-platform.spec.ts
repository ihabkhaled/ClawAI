// Every other chat mode asks the one platform decision through the gateway (rules/59).
import { vi } from 'vitest';

import { type ChatMessage } from '../../../../generated/prisma';
import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { type ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import { type ModelContextWindowClient } from '../../clients/model-context-window.client';
import { type ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { ChatContextGatewayManager } from '../chat-context-gateway.manager';
import { type ContextAssemblyManager } from '../context-assembly.manager';
import { type PlatformNeedManager } from '../platform-need.manager';

const row = {
  id: 'm1',
  threadId: 'thread-1',
  role: 'USER',
  content: 'open an issue for this bug',
  metadata: null,
} as unknown as ChatMessage;

function harness(prepare: ReturnType<typeof vi.fn>) {
  return new ChatContextGatewayManager(
    {
      findRecentByThreadId: async () => [row],
      findById: async () => row,
      updateMetadata: async () => Promise.resolve(),
    } as unknown as ChatMessagesRepository,
    { findById: async () => null } as unknown as ChatThreadsRepository,
    {
      assemble: async (_userId: string, messages: ChatMessage[]) => ({
        systemPrompt: null,
        memories: [],
        crossThread: null,
        threadMessages: messages,
        fileContents: [],
      }),
    } as unknown as ContextAssemblyManager,
    { findContextWindowTokens: async () => 200_000 } as unknown as ModelContextWindowClient,
    undefined,
    { prepare } as unknown as PlatformNeedManager,
  );
}

describe('ChatContextGatewayManager and platform tools', () => {
  it.each([
    ChatSurface.COMPARE,
    ChatSurface.CONSENSUS,
    ChatSurface.ESCALATION,
    ChatSurface.DECOMPOSE,
    ChatSurface.BEST_OF_N,
    ChatSurface.PIPELINE,
    ChatSurface.COST_ENSEMBLE,
    ChatSurface.ROLE_PACK,
  ])(
    '%s asks the platform decision once with the turn text and returns its context',
    async (surface) => {
      const prepare = vi.fn(async ({ context }: { context: object }) => ({
        ...context,
        platformAuto: true,
      }));

      const bundle = await harness(prepare).build({
        userId: 'user-1',
        threadId: 'thread-1',
        surface,
      });

      expect(prepare).toHaveBeenCalledTimes(1);
      expect(prepare).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          threadId: 'thread-1',
          messageId: 'm1',
          surface,
          text: 'open an issue for this bug',
        }),
      );
      expect(bundle.context.platformAuto).toBe(true);
    },
  );

  it('a hand-built gateway with no platform manager is exactly what it was', async () => {
    const gateway = new ChatContextGatewayManager(
      {
        findRecentByThreadId: async () => [row],
        findById: async () => row,
        updateMetadata: vi.fn(),
      } as never,
      { findById: async () => null } as never,
      {
        assemble: async (_u: string, messages: ChatMessage[]) => ({
          systemPrompt: null,
          memories: [],
          crossThread: null,
          threadMessages: messages,
          fileContents: [],
        }),
      } as never,
      { findContextWindowTokens: async () => 200_000 } as never,
    );

    const bundle = await gateway.build({
      userId: 'user-1',
      threadId: 'thread-1',
      surface: ChatSurface.COMPARE,
    });

    expect(bundle.context.platformAuto).toBeUndefined();
  });
});
