import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { PluginInvokePort } from '../clients/plugin-invoke.port';
import {
  ANSWER_SEGMENT_MAX_CHARS,
  ANSWER_SEGMENT_MAX_COUNT,
} from '../constants/answer-segment.constants';
import { MEDIA_TOOL_NAME } from '../constants/media-tools.constants';
import { MediaKind } from '../enums/media-kind.enum';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { MediaToolLoopManager } from '../managers/media-tool-loop.manager';
import { PluginToolLoopManager } from '../managers/plugin-tool-loop.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import { keepAnswerSegment } from '../utilities/answer-segment.utility';
import { buildToolMetaPart, mediaGenerationsField } from '../utilities/media-metadata.utility';
import { redactZeroRetentionMetadata } from '../utilities/zero-retention.utility';

const gateway = vi.hoisted(() => ({
  startMedia: vi.fn(),
  awaitMedia: vi.fn(),
  cancelMedia: vi.fn(),
}));
vi.mock('../utilities/media-gateway.utility', () => gateway);

const INSTALL = '11111111-1111-4111-8111-111111111111';

function context(overrides: Partial<AssembledContext> = {}): AssembledContext {
  return {
    userId: 'user-1',
    systemPrompt: null,
    threadMessages: [
      { id: 'um-1', threadId: 'th-1', role: 'USER', content: 'draw me a red fox', metadata: null },
    ],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    platformSurface: ChatSurface.CHAT,
    pluginRefs: [{ installId: INSTALL, label: 'Web fetch' }],
    ...overrides,
  } as unknown as AssembledContext;
}

function response(content: string, toolCalls?: NormalizedToolCall[]): LlmResponse {
  return { content, provider: 'p', model: 'm', toolCalls } as LlmResponse;
}

function toolCall(name: string, id: string): NormalizedToolCall {
  return {
    callId: id,
    nativeName: name,
    toolName: name,
    toolVersion: '1',
    operation: 'call',
    targetId: INSTALL,
    arguments: { prompt: 'a red fox' },
  };
}

function fakeStream() {
  const emitAssistantSegment = vi.fn();
  return {
    emitAssistantSegment,
    service: { emitAssistantSegment } as unknown as ChatStreamService,
  };
}

function keep(content: string, segments: string[] = [], overrides: Partial<AssembledContext> = {}) {
  const stream = fakeStream();
  keepAnswerSegment({
    segments,
    content,
    context: context(overrides),
    threadId: 'th-1',
    stream: stream.service,
  });
  return { segments, emit: stream.emitAssistantSegment };
}

describe('keepAnswerSegment', () => {
  it('keeps the words and sends one frame with their position', () => {
    const { segments, emit } = keep('  Let me check.  ', ['First.']);
    expect(segments).toEqual(['First.', 'Let me check.']);
    expect(emit).toHaveBeenCalledWith('th-1', { index: 1, text: 'Let me check.' });
  });

  it.each(['<think>secret plan</think>Let me check.', 'secret plan</think>Let me check.'])(
    'never keeps reasoning: %s',
    (content) => {
      expect(keep(content).segments).toEqual(['Let me check.']);
    },
  );

  it.each(['', '   ', '<think>only reasoning</think>'])(
    'ignores a turn that said nothing',
    (said) => {
      const { segments, emit } = keep(said);
      expect(segments).toEqual([]);
      expect(emit).not.toHaveBeenCalled();
    },
  );

  it('caps the length without splitting a surrogate pair', () => {
    const { segments } = keep(`${'a'.repeat(ANSWER_SEGMENT_MAX_CHARS - 1)}\u{1F98A}tail`);
    expect(segments[0]).toBe('a'.repeat(ANSWER_SEGMENT_MAX_CHARS - 1));
  });

  it('caps the number of bubbles', () => {
    const full = Array.from({ length: ANSWER_SEGMENT_MAX_COUNT }, (_, index) => String(index));
    const { segments, emit } = keep('one more', full);
    expect(segments).toHaveLength(ANSWER_SEGMENT_MAX_COUNT);
    expect(emit).not.toHaveBeenCalled();
  });

  it.each([{ platformSurface: ChatSurface.COMPARE }, { mediaFinalStep: true }])(
    'keeps but does not stream what is not the chat answer: %o',
    (overrides) => {
      const { segments, emit } = keep('Let me check.', [], overrides);
      expect(segments).toEqual(['Let me check.']);
      expect(emit).not.toHaveBeenCalled();
    },
  );
});

describe('interim bubbles in the plugin tool loop', () => {
  function run(rounds: LlmResponse[]) {
    const stream = fakeStream();
    const port: PluginInvokePort = {
      resolve: vi.fn().mockResolvedValue({
        tools: [
          {
            nativeName: 'plugin_fetch',
            installId: INSTALL,
            pluginSlug: 'web-fetch',
            toolName: 'fetch_page',
            title: 'Fetch a page',
            description: 'Reads a page.',
            inputSchema: { type: 'object', properties: {} },
            riskLevel: 'READ',
          },
        ],
        systemBlock: 'You may use the mentioned plugins.',
        limits: { maxRounds: 3, maxCallsPerTurn: 6, timeoutMs: 30_000 },
        notices: [],
      }),
      invoke: vi.fn().mockResolvedValue({
        status: PluginInvokeStatus.OK,
        content: 'page text',
        truncated: false,
        durationMs: 1,
      }),
    };
    const queue = [...rounds];
    const callModel = vi.fn(() => Promise.resolve(queue.shift() ?? response('done')));
    const manager = new PluginToolLoopManager(port, undefined, stream.service);
    const result = manager.run({
      context: context(),
      executionOptions: undefined,
      threadId: 'th-1',
      messageId: 'um-1',
      callModel,
    });
    return { result, callModel, emit: stream.emitAssistantSegment };
  }

  it('keeps one bubble per tool turn and leaves content as the final answer only', async () => {
    const { result, callModel, emit } = run([
      response('Let me open the page.', [toolCall('plugin_fetch', 'c1')]),
      response('Now the second one.', [toolCall('plugin_fetch', 'c2')]),
      response('Here is the answer.'),
    ]);
    const answer = await result;
    expect(answer.content).toBe('Here is the answer.');
    expect(answer.answerSegments).toEqual(['Let me open the page.', 'Now the second one.']);
    expect(emit.mock.calls.map((args) => args[1].index)).toEqual([0, 1]);
    // One model call per round, as before: the bubbles are text already paid for.
    expect(callModel).toHaveBeenCalledTimes(3);
  });

  it('adds no key when no tool turn said anything', async () => {
    const { result } = run([response('', [toolCall('plugin_fetch', 'c1')]), response('Answer.')]);
    expect(await result).not.toHaveProperty('answerSegments');
  });

  it('keeps what was said when the turn is stopped', async () => {
    const { result } = run([
      response('Let me open the page.', [toolCall('plugin_fetch', 'c1')]),
      { ...response(''), finishReason: 'cancelled' },
    ]);
    expect((await result).answerSegments).toEqual(['Let me open the page.']);
  });
});

describe('interim bubbles in the media tool loop', () => {
  const imageTool = MEDIA_TOOL_NAME.get(MediaKind.IMAGE) ?? '';

  beforeEach(() => {
    gateway.startMedia
      .mockReset()
      .mockResolvedValue({ ok: true, id: 'gen-1', provider: 'IMAGE_GEMINI', model: 'img' });
    gateway.awaitMedia.mockReset().mockResolvedValue({
      state: 'completed',
      snapshot: { id: 'gen-1', status: 'COMPLETED', mimeType: 'image/png' },
    });
  });

  async function run(first: string) {
    const stream = fakeStream();
    const access = {
      hasPlanFeatureFor: vi.fn().mockResolvedValue(true),
    } as unknown as AccessControlService;
    const manager = new MediaToolLoopManager(access, undefined, undefined, stream.service);
    const queue = [response(first, [toolCall(imageTool, 'c1')]), response('Here is your fox.')];
    const answer = await manager.run({
      context: context({ pluginRefs: undefined }),
      executionOptions: undefined,
      callModel: () => Promise.resolve(queue.shift() ?? response('done')),
      planRefusal: () => response('upgrade'),
    });
    return { answer, emit: stream.emitAssistantSegment };
  }

  it('keeps what the model said before making the media and streams it to the thread', async () => {
    const { answer, emit } = await run('I will draw it with a soft light.');
    expect(answer.content).toBe('Here is your fox.');
    expect(answer.answerSegments).toEqual(['I will draw it with a soft light.']);
    expect(emit).toHaveBeenCalledWith('th-1', {
      index: 0,
      text: 'I will draw it with a soft light.',
    });
  });

  it('never keeps a claim of media that does not exist yet', async () => {
    const { answer } = await run('Sure thing.\nI have created the image.');
    expect(answer.answerSegments).toEqual(['Sure thing.']);
  });
});

describe('storing interim bubbles', () => {
  const answer = { ...response('Final.'), answerSegments: ['Looking.'] };

  it('stores them on a chat answer and on lane and lab answers', () => {
    expect(buildToolMetaPart(answer)).toEqual({ answerSegments: ['Looking.'] });
    expect(mediaGenerationsField(answer)).toEqual({ answerSegments: ['Looking.'] });
    expect(buildToolMetaPart(response('Final.'))).toEqual({});
  });

  it('drops them under zero data retention', () => {
    expect(redactZeroRetentionMetadata({ answerSegments: ['Looking.'] })).toEqual({
      zeroRetention: true,
    });
  });
});
