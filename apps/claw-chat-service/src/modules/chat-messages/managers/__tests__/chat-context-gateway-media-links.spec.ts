// Compare and the labs read the turn's links through the one gateway (ADR-271, rules/59).
import { type Mock, vi } from 'vitest';

import { type ChatMessage } from '../../../../generated/prisma';
import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { MediaLinkOrigin } from '../../../../common/enums/media-link-origin.enum';
import { type ChatThreadsRepository } from '../../../chat-threads/repositories/chat-threads.repository';
import { type ModelContextWindowClient } from '../../clients/model-context-window.client';
import { type ChatMessagesRepository } from '../../repositories/chat-messages.repository';
import type { AssembledContext } from '../../types/context.types';
import type { StoredMediaLink } from '../../types/media-link-turn.types';
import { ChatContextGatewayManager } from '../chat-context-gateway.manager';
import { type ContextAssemblyManager } from '../context-assembly.manager';
import { type MediaLinkManager } from '../media-link.manager';

const PAGE = 'https://video.example.test/watch?v=1';
const FOUND = 'https://video.example.test/watch?v=found';

const link = (url: string, origin: MediaLinkOrigin): StoredMediaLink => ({
  url,
  origin,
  platform: 'youtube',
  canonicalUrl: url,
  title: 'Launch day',
  description: '',
  uploader: null,
  durationSeconds: 60,
  captionLanguage: null,
  captionSource: null,
  transcript: [],
});

const turn = (content: string, metadata: unknown = null): ChatMessage =>
  ({ id: 'm1', threadId: 'thread-1', role: 'USER', content, metadata }) as unknown as ChatMessage;

type Harness = {
  gateway: ChatContextGatewayManager;
  prepare: Mock;
  updateMetadata: Mock;
  assemble: Mock;
  withLinkedMedia: Mock;
};

function harness(row: ChatMessage, links: StoredMediaLink[], fileIds: string[] = []): Harness {
  const prepare = vi.fn(async () => ({ links, fileIds }));
  const updateMetadata = vi.fn(async () => Promise.resolve());
  const assemble = vi.fn(async (_userId: string, messages: ChatMessage[]) => ({
    systemPrompt: null,
    memories: [],
    crossThread: null,
    threadMessages: messages,
    fileContents: [],
  }));
  const withLinkedMedia = vi.fn(async (context: AssembledContext) => ({
    ...context,
    mediaLinkEvidence: 'added',
  }));
  const gateway = new ChatContextGatewayManager(
    {
      findRecentByThreadId: async () => [row],
      findById: async () => row,
      updateMetadata,
    } as unknown as ChatMessagesRepository,
    { findById: async () => null } as unknown as ChatThreadsRepository,
    { assemble, withLinkedMedia } as unknown as ContextAssemblyManager,
    { findContextWindowTokens: async () => 200_000 } as unknown as ModelContextWindowClient,
    { prepare } as unknown as MediaLinkManager,
  );
  return { gateway, prepare, updateMetadata, assemble, withLinkedMedia };
}

const build = (surface: ChatSurface, researchEvidenceInstruction?: string) => ({
  userId: 'user-1',
  threadId: 'thread-1',
  surface,
  researchEvidenceInstruction,
});

describe('ChatContextGatewayManager and linked media', () => {
  it.each([
    ChatSurface.COMPARE,
    ChatSurface.CONSENSUS,
    ChatSurface.ESCALATION,
    ChatSurface.REPAIR,
    ChatSurface.DECOMPOSE,
    ChatSurface.BEST_OF_N,
    ChatSurface.VERIFY,
    ChatSurface.PIPELINE,
    ChatSurface.COST_ENSEMBLE,
    ChatSurface.ROLE_PACK,
  ])('reads a pasted link on %s, stores it and attaches the download', async (surface) => {
    const h = harness(turn(PAGE), [link(PAGE, MediaLinkOrigin.PASTED)], ['f-1']);

    const bundle = await h.gateway.build(build(surface));

    expect(h.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user-1', threadId: 'thread-1', text: PAGE }),
    );
    expect(h.updateMetadata).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ fileIds: ['f-1'] }),
    );
    expect(bundle.fileIds).toEqual(['f-1']);
    expect(h.assemble.mock.calls[0]?.[4]).toEqual(['f-1']);
  });

  it('reads the video among the result pages of a lab search', async () => {
    const h = harness(turn('find the launch video'), [link(FOUND, MediaLinkOrigin.SEARCH)]);

    await h.gateway.build(
      build(ChatSurface.REPAIR, `<web_source n="1" url="${FOUND}" title="t">x</web_source>`),
    );

    expect(h.prepare).toHaveBeenCalledWith(expect.objectContaining({ searchUrls: [FOUND] }));
  });

  it.each([
    ['the agent surface', ChatSurface.AGENT, PAGE, null],
    ['a turn already read', ChatSurface.COMPARE, PAGE, { mediaLinks: [] }],
    ['a turn without a link', ChatSurface.COMPARE, 'hello', null],
  ])('reads nothing for %s', async (_name, surface, content, metadata) => {
    const h = harness(turn(content, metadata), []);

    await h.gateway.build(build(surface));

    expect(h.prepare).not.toHaveBeenCalled();
    expect(h.updateMetadata).not.toHaveBeenCalled();
  });

  it('reads the typed link an agent run asks for, not the composed message', async () => {
    const h = harness(turn('composed prompt'), [link(PAGE, MediaLinkOrigin.PASTED)]);

    await h.gateway.build({ ...build(ChatSurface.AGENT), linkText: PAGE });

    expect(h.prepare).toHaveBeenCalledWith(expect.objectContaining({ text: PAGE }));
  });

  const search = (urls: string[]) => ({
    context: { fileContents: [] } as unknown as AssembledContext,
    userId: 'user-1',
    threadId: 'thread-1',
    question: 'find the launch video',
    urls,
    settings: undefined,
  });

  it('adds videos a later search found, keeping the links the turn already had', async () => {
    const earlier = link(PAGE, MediaLinkOrigin.PASTED);
    const found = link(FOUND, MediaLinkOrigin.SEARCH);
    const h = harness(turn(PAGE, { mediaLinks: [earlier] }), [found]);

    const context = await h.gateway.withSearchLinks(search([PAGE, FOUND]));

    expect(h.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ searchUrls: [FOUND], searchOnly: true }),
    );
    expect(h.updateMetadata).toHaveBeenCalledWith(
      'm1',
      expect.objectContaining({ mediaLinks: [earlier, found] }),
    );
    expect(context.mediaLinkEvidence).toBe('added');
  });

  it('leaves the context alone when the search found no platform page', async () => {
    const h = harness(turn('find it'), []);
    const request = search([FOUND]);

    await expect(h.gateway.withSearchLinks(request)).resolves.toBe(request.context);
    expect(h.withLinkedMedia).not.toHaveBeenCalled();
    expect(h.updateMetadata).not.toHaveBeenCalled();
  });

  it('lets a lab follow-up download a link an earlier turn only read', async () => {
    const earlier = {
      ...turn(PAGE, { mediaLinks: [link(PAGE, MediaLinkOrigin.PASTED)] }),
      id: 'm0',
    };
    const followUp = turn('what colour is the car?');
    const h = harness(followUp, [], []);
    const gateway = new ChatContextGatewayManager(
      {
        findRecentByThreadId: async () => [followUp, earlier],
        updateMetadata: h.updateMetadata,
      } as unknown as ChatMessagesRepository,
      { findById: async () => null } as unknown as ChatThreadsRepository,
      { assemble: h.assemble } as unknown as ContextAssemblyManager,
      { findContextWindowTokens: async () => 200_000 } as unknown as ModelContextWindowClient,
      { prepare: h.prepare } as unknown as MediaLinkManager,
    );

    await gateway.build(build(ChatSurface.COMPARE));

    expect(h.prepare).toHaveBeenCalledWith(
      expect.objectContaining({ known: [expect.objectContaining({ url: PAGE })] }),
    );
  });

  it('counts the search video already watched for this message', async () => {
    const watched = { ...link(PAGE, MediaLinkOrigin.SEARCH), fileId: 'f-0' };
    const h = harness(turn('find it', { mediaLinks: [watched] }), []);

    await h.gateway.withSearchLinks(search([FOUND]));

    expect(h.prepare).toHaveBeenCalledWith(expect.objectContaining({ searchWatched: 1 }));
  });

  it('hands a second lane the link the message already has, without reading it again', async () => {
    const stored = link(FOUND, MediaLinkOrigin.SEARCH);
    const h = harness(turn('find it', { mediaLinks: [stored] }), []);

    await h.gateway.withSearchLinks(search([FOUND]));

    expect(h.prepare).not.toHaveBeenCalled();
    expect(h.withLinkedMedia.mock.calls[0]?.[2]).toEqual([stored]);
  });

  it('adds nothing a context already carries', async () => {
    const h = harness(turn('find it', { mediaLinks: [link(FOUND, MediaLinkOrigin.SEARCH)] }), []);
    const request = {
      ...search([FOUND]),
      context: {
        fileContents: [],
        mediaLinkEvidence: `<linked_media url="${FOUND}" platform="youtube">`,
      } as unknown as AssembledContext,
    };

    await expect(h.gateway.withSearchLinks(request)).resolves.toBe(request.context);
  });

  it('reads one video once when two lanes search at the same time', async () => {
    const row = turn('find it');
    const h = harness(row, [link(FOUND, MediaLinkOrigin.SEARCH)]);
    h.updateMetadata.mockImplementation(async (_id: string, metadata: unknown) => {
      Object.assign(row, { metadata });
    });

    await Promise.all([
      h.gateway.withSearchLinks(search([FOUND])),
      h.gateway.withSearchLinks(search([FOUND])),
    ]);

    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(h.withLinkedMedia).toHaveBeenCalledTimes(2);
  });

  it('keeps the context when reading the search links fails', async () => {
    const h = harness(turn('find it'), []);
    h.prepare.mockRejectedValue(new Error('down'));
    const request = search([FOUND]);

    await expect(h.gateway.withSearchLinks(request)).resolves.toBe(request.context);
  });
});
