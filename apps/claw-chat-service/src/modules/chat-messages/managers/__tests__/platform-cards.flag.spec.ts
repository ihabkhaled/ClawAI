// M3: a turn pauses for a connect or approval card only when the client that SENT the message said it can show one.
// An edit or a Regenerate carries no flag of its own: it keeps the one stored with the original message.
import { vi } from 'vitest';

import { type ChatMessage } from '../../../../generated/prisma';
import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { type ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import { type ModelContextWindowClient } from '../../clients/model-context-window.client';
import { editMessageSchema } from '../../dto/edit-message.dto';
import { regenerateMessageSchema } from '../../dto/regenerate-message.dto';
import { PluginConnectOutcome } from '../../enums/plugin-connect-state.enum';
import { PluginNoticeCode } from '../../enums/plugin-notice-code.enum';
import { type ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import { withoutMediaLinks } from '../../utilities/media-link.utility';
import { readPlatformCards, withPlatformCards } from '../../utilities/plugin-refs.utility';
import { buildUserMessageMetadata } from '../../utilities/user-message-metadata.utility';
import { ChatContextGatewayManager } from '../chat-context-gateway.manager';
import { type ContextAssemblyManager } from '../context-assembly.manager';
import { PlatformNeedManager } from '../platform-need.manager';
import type { CreateMessageDto } from '../../dto/create-message.dto';
import type { AssembledContext } from '../../types/context.types';

const dtoOf = (overrides: Partial<CreateMessageDto> = {}): CreateMessageDto =>
  ({ threadId: 't1', content: 'hi', ...overrides }) as CreateMessageDto;

describe('the platformCards flag is stored with the sent message', () => {
  it('stores true when the client sent true, and nothing otherwise', () => {
    expect(buildUserMessageMetadata(dtoOf({ platformCards: true }), null)).toEqual({
      platformCards: true,
    });
    expect(buildUserMessageMetadata(dtoOf({ platformCards: false }), null)).toBeUndefined();
    expect(buildUserMessageMetadata(dtoOf(), null)).toBeUndefined();
  });

  it('is read back only when it is exactly true', () => {
    expect(readPlatformCards({ platformCards: true })).toBe(true);
    expect(readPlatformCards({ platformCards: 'true' })).toBe(false);
    expect(readPlatformCards({})).toBe(false);
    expect(readPlatformCards(null)).toBe(false);
  });
});

describe('edit and Regenerate keep the stored flag and cannot change it', () => {
  it('neither request can carry the flag: an extra field is dropped, so a client cannot grant itself cards', () => {
    const edited = editMessageSchema.parse({ content: 'new words', platformCards: true });
    const regenerated = regenerateMessageSchema.parse({ platformCards: true }) as object;
    expect('platformCards' in edited).toBe(false);
    expect('platformCards' in regenerated).toBe(false);
  });

  it('the stored flag survives what an edit does to the message (links dropped, save mode set)', () => {
    const stored = {
      platformCards: true,
      mediaLinks: [{ fileId: 'f1', url: 'https://x.example' }],
      fileIds: ['f1'],
    };
    const afterEdit = { ...(withoutMediaLinks(stored) ?? stored), contextSaveMode: 'AUTO' };
    expect(readPlatformCards(afterEdit)).toBe(true);
  });

  it('a re-run of a message sent WITH the flag still gets the card; one sent without it never does', () => {
    const context = { userId: 'u1' } as unknown as AssembledContext;
    expect(withPlatformCards(context, { platformCards: true }).platformCards).toBe(true);
    expect(withPlatformCards(context, { clientIntent: 'edit' }).platformCards).toBeUndefined();
    expect(withPlatformCards(context, null).platformCards).toBeUndefined();
  });

  it.each([
    ['sent with the flag (edited or regenerated later)', { platformCards: true }, true],
    ['sent by a client that never sent it', null, false],
  ])(
    'the lab gateway reads the flag from the stored message: %s',
    async (_label, metadata, expected) => {
      const row = {
        id: 'm1',
        threadId: 'thread-1',
        role: 'USER',
        content: 'open an issue for this bug',
        metadata,
      } as unknown as ChatMessage;
      const prepare = vi.fn(async ({ context }: { context: object }) => context);
      const gateway = new ChatContextGatewayManager(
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

      await gateway.build({ userId: 'user-1', threadId: 'thread-1', surface: ChatSurface.COMPARE });

      const seen = prepare.mock.calls[0]?.[0] as { context: AssembledContext };
      expect(seen.context.platformCards === true).toBe(expected);
    },
  );
});

describe('PlatformNeedManager pauses for the connect card only for a client that can show it', () => {
  const GITHUB = {
    slug: 'github',
    name: 'GitHub',
    summary: 'Issues and pull requests',
    iconKey: 'github',
    category: 'dev',
    authKind: 'OAUTH2_PKCE',
    connected: false,
  };

  function manager() {
    const connect = {
      connect: vi.fn().mockResolvedValue({ outcome: PluginConnectOutcome.DECLINED }),
    };
    const port = {
      candidates: vi
        .fn()
        .mockResolvedValue({ candidates: [GITHUB], maxPerTurn: 3, requestTtlMs: 600_000 }),
    };
    const planner = {
      askPlanner: vi.fn().mockResolvedValue({ use: [], connect: 'github' }),
    };
    return {
      connect,
      planner,
      subject: new PlatformNeedManager(port as never, connect as never, planner as never),
    };
  }

  const turn = (platformCards: boolean | undefined, messageId: string) => ({
    context: {
      userId: 'user-1',
      systemPrompt: null,
      ...(platformCards === undefined ? {} : { platformCards }),
    } as unknown as AssembledContext,
    userId: 'user-1',
    threadId: 'thread-1',
    messageId,
    surface: ChatSurface.CHAT,
    text: 'please open an issue on GitHub for this bug',
  });

  it('a client that sent the flag gets the card (the pause runs)', async () => {
    const { subject, connect } = manager();
    await subject.prepare(turn(true, 'm-with-flag'));
    expect(connect.connect).toHaveBeenCalledTimes(1);
  });

  it('a client that never sent it is never made to wait: the answer comes at once with the notice', async () => {
    const { subject, connect } = manager();
    const started = Date.now();
    const answered = await subject.prepare(turn(undefined, 'm-no-flag'));
    expect(Date.now() - started).toBeLessThan(1000);
    expect(connect.connect).not.toHaveBeenCalled();
    expect(answered.platformNotices).toEqual([
      { code: PluginNoticeCode.CONNECT_UNAVAILABLE, pluginSlug: 'github' },
    ]);
  });

  it('the answer for a client with no card is not remembered: the same message re-run by a client with the card pauses', async () => {
    const { subject, connect } = manager();
    await subject.prepare(turn(undefined, 'm-same'));
    expect(connect.connect).not.toHaveBeenCalled();
    await subject.prepare(turn(true, 'm-same'));
    expect(connect.connect).toHaveBeenCalledTimes(1);
  });
});
