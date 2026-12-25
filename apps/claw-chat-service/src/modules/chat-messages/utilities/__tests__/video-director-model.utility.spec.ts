import { vi } from 'vitest';

import type { ChatMessage } from '../../../../generated/prisma';
import type { AssembledContext } from '../../types/context.types';
import { buildDirectorModel, chatModelOf, pickedModelPart } from '../video-director-model.utility';

const message = (
  id: string,
  role: 'USER' | 'ASSISTANT',
  provider: string | null = null,
  model: string | null = null,
): ChatMessage =>
  ({
    id,
    threadId: 'thread-1',
    role,
    content: `text ${id}`,
    provider,
    model,
    metadata: null,
  }) as unknown as ChatMessage;

const contextOf = (threadMessages: ChatMessage[]): AssembledContext =>
  ({ userId: 'user-1', threadMessages }) as unknown as AssembledContext;

const REAL_MODELS: ReadonlyArray<[string, string]> = [
  ['ANTHROPIC', 'fake-claude'],
  ['OPENAI', 'fake-gpt'],
  ['GEMINI', 'fake-gemini'],
  ['OLLAMA_CLOUD', 'fake-ollama'],
];

describe('chatModelOf', () => {
  it.each(REAL_MODELS)('names the %s model that answered last', (provider, model) => {
    const messages = [message('a', 'USER'), message('b', 'ASSISTANT', provider, model)];
    expect(chatModelOf(messages)).toEqual({ provider, model });
  });

  it('skips picture, video and file answers and takes the chat model before them', () => {
    const messages = [
      message('a', 'ASSISTANT', 'ANTHROPIC', 'fake-claude'),
      message('b', 'ASSISTANT', 'IMAGE_GEMINI', 'img'),
      message('c', 'ASSISTANT', 'VIDEO_GROK', 'clip'),
      message('d', 'ASSISTANT', 'FILE_GENERATION', 'file'),
      message('e', 'USER'),
    ];
    expect(chatModelOf(messages)).toEqual({ provider: 'ANTHROPIC', model: 'fake-claude' });
  });

  it('answers undefined when no chat model answered in this thread', () => {
    expect(chatModelOf([message('a', 'USER')])).toBeUndefined();
    expect(chatModelOf([message('a', 'ASSISTANT', 'VIDEO_GROK', 'clip')])).toBeUndefined();
  });
});

describe('pickedModelPart', () => {
  const thread = { preferredProvider: 'ANTHROPIC', preferredModel: 'fake-claude' };

  it('names the chat model the user picked', () => {
    expect(pickedModelPart({ ...thread, routingMode: 'MANUAL_MODEL' })).toEqual({
      pickedModel: { provider: 'ANTHROPIC', model: 'fake-claude' },
    });
  });

  it.each([
    { ...thread, routingMode: 'AUTO' as const },
    { ...thread, routingMode: 'MANUAL_MODEL' as const, preferredModel: null },
    { ...thread, routingMode: 'MANUAL_MODEL' as const, preferredProvider: 'VIDEO_GROK' },
  ])('names nothing for $routingMode $preferredProvider $preferredModel', (row) => {
    expect(pickedModelPart(row)).toEqual({});
  });
});

describe('buildDirectorModel', () => {
  it('lets the picked model direct on the first message, before any answer exists', async () => {
    const callProvider = vi.fn().mockResolvedValue({ content: '{"ok":true}' });
    const ask = buildDirectorModel({
      context: contextOf([message('m1', 'USER')]),
      routingMode: 'MANUAL_MODEL',
      pickedModel: { provider: 'ANTHROPIC', model: 'fake-claude' },
      callProvider,
    });
    expect(await ask?.({ system: 's', user: 'a fox', maxOutputTokens: 900 })).toBe('{"ok":true}');
    expect(callProvider.mock.calls[0]?.slice(0, 2)).toEqual(['ANTHROPIC', 'fake-claude']);
  });

  const call = { system: 'write the board', user: 'a fox', maxOutputTokens: 900 };

  it.each(REAL_MODELS)(
    'runs the storyboard call on the %s chat model, once per call',
    async (provider, model) => {
      const callProvider = vi.fn().mockResolvedValue({ content: '{"ok":true}' });
      const ask = buildDirectorModel({
        context: contextOf([
          message('m1', 'USER'),
          message('m2', 'ASSISTANT', provider, model),
          message('m3', 'USER'),
        ]),
        routingMode: 'AUTO',
        callProvider,
      });
      expect(await ask?.(call)).toBe('{"ok":true}');
      expect(await ask?.(call)).toBe('{"ok":true}');
      expect(callProvider).toHaveBeenCalledTimes(2);
      const [firstProvider, firstModel, turnContext, , , settings, mode, , , paygCall] =
        callProvider.mock.calls[0] ?? [];
      expect([firstProvider, firstModel, mode]).toEqual([provider, model, 'AUTO']);
      expect(settings).toEqual({ maxTokens: 900 });
      const turns = (turnContext as AssembledContext).threadMessages;
      expect(turns).toHaveLength(1);
      expect(turns[0]?.content).toBe('write the board\n\na fox');
      // One hold key per call, under an id of this run.
      const keys = callProvider.mock.calls.map(
        (args) => (args[9] as { requestId: string }).requestId,
      );
      expect(keys).toEqual([
        expect.stringMatching(/^video-director:[0-9a-f-]{36}:1$/),
        expect.stringMatching(/^video-director:[0-9a-f-]{36}:2$/),
      ]);
      expect(paygCall).toMatchObject({ workflow: 'video-director', threadId: 'thread-1' });
    },
  );

  it('is undefined without a chat model so the planner chain writes', () => {
    expect(
      buildDirectorModel({
        context: contextOf([message('m1', 'USER')]),
        routingMode: undefined,
        callProvider: vi.fn(),
      }),
    ).toBeUndefined();
  });

  it('says null when the model fails or answers nothing, so the planner chain takes over', async () => {
    const context = contextOf([
      message('m1', 'ASSISTANT', 'ANTHROPIC', 'fake-claude'),
      message('m2', 'USER'),
    ]);
    const blank = buildDirectorModel({
      context,
      routingMode: undefined,
      callProvider: vi.fn().mockResolvedValue({ content: '   ' }),
    });
    const broken = buildDirectorModel({
      context,
      routingMode: undefined,
      callProvider: vi.fn().mockRejectedValue(new Error('quota')),
    });
    expect(await blank?.(call)).toBeNull();
    expect(await broken?.(call)).toBeNull();
  });
});
