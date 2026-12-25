import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../app/config/app.config';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import {
  MEDIA_BESIDE_ANSWER_NOTE,
  MEDIA_LANE_TIMED_OUT_TEXT,
  MEDIA_STOPPED_TEXT,
  MEDIA_TOOL_NAME,
} from '../constants/media-tools.constants';
import { MediaKind } from '../enums/media-kind.enum';
import { MediaToolLoopManager } from '../managers/media-tool-loop.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import type { VideoProjectDispatchManager } from '../managers/video-project-dispatch.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { ParallelModelResponse } from '../types/parallel.types';
import type { StreamContext } from '../types/stream-execution.types';
import type { TurnChargeClaims } from '../types/turn-charge.types';
import { besideMediaContext } from '../utilities/candidate-attempt.utility';
import { runAsChargedTurn } from '../utilities/turn-charge.utility';

// A Compare lane that runs out of time after its media was made keeps the card, and a model that
// refuses the request because it carries tools gets the media made instead of saying it has none.

const gateway = vi.hoisted(() => ({
  startMedia: vi.fn(),
  awaitMedia: vi.fn(),
  cancelMedia: vi.fn(),
}));
vi.mock('../utilities/media-gateway.utility', () => gateway);

const LANE_TIMEOUT_MS = 300;
vi.spyOn(AppConfig, 'get').mockReturnValue({
  OLLAMA_GENERATE_TIMEOUT_MS: LANE_TIMEOUT_MS,
} as ReturnType<typeof AppConfig.get>);

const PROJECT = { kind: MediaKind.VIDEO_PROJECT, id: 'vp-1', status: 'in_progress', prompt: 'p' };
const NO_TOOL = 'I have no tool for that.';
const REST = 'Here is the rest of it.';
const claims = { claim: vi.fn().mockResolvedValue(true) } as unknown as TurnChargeClaims;

function context(text: string, surface = ChatSurface.CHAT): AssembledContext {
  return {
    userId: 'user-1',
    systemPrompt: '',
    threadMessages: [{ id: 'um-1', threadId: 'th-1', role: 'USER', content: text, metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
    platformSurface: surface,
  } as unknown as AssembledContext;
}

function setup(plan = true) {
  const videoProjects = {
    dispatch: vi.fn().mockResolvedValue({
      content: 'Your video is planned.',
      provider: 'GROK',
      model: 'grok-4',
      mediaGenerations: [PROJECT],
    }),
    fromToolCall: vi.fn().mockResolvedValue(undefined),
  };
  const manager = new MediaToolLoopManager(
    { hasPlanFeatureFor: vi.fn().mockResolvedValue(plan) } as unknown as AccessControlService,
    undefined,
    undefined,
    undefined,
    undefined,
    videoProjects as unknown as VideoProjectDispatchManager,
  );
  return { manager, videoProjects };
}

/** A model whose first request is refused because it carries tools; the plain one is answered. */
function refusing(
  manager: MediaToolLoopManager,
  text: string,
  surface = ChatSurface.CHAT,
  callModel = vi.fn(),
) {
  callModel
    .mockRejectedValueOnce(new Error('this model does not support tools'))
    .mockImplementation(({ context: asked }: { context: AssembledContext }) =>
      Promise.resolve({
        // Told that the platform takes the media, the model writes the rest; untold, it denies.
        content: asked.systemPrompt?.includes(MEDIA_BESIDE_ANSWER_NOTE) ? REST : NO_TOOL,
        provider: 'GROK',
        model: 'grok-4',
        outputTokens: 7,
      }),
    );
  return manager.run({
    context: context(text, surface),
    executionOptions: undefined,
    callModel,
    planRefusal: () => ({ content: 'upgrade' }) as LlmResponse,
  });
}

beforeEach(() => {
  gateway.startMedia
    .mockReset()
    .mockResolvedValue({ ok: true, id: 'gen-1', provider: 'IMAGE_GEMINI', model: 'm' });
  gateway.awaitMedia.mockReset().mockResolvedValue({
    state: 'completed',
    snapshot: { id: 'gen-1', status: 'COMPLETED' },
  });
});

describe('a model that refuses the tools on the first try', () => {
  it('gets the picture made, once, beside the text and usage of the model', async () => {
    const answer = await refusing(setup().manager, 'draw me a picture of a red fox');
    expect(gateway.startMedia).toHaveBeenCalledOnce();
    expect(answer.mediaGenerations).toHaveLength(1);
    expect(answer.content).toContain(REST);
    expect(answer.content).not.toContain(NO_TOOL);
    expect(answer.outputTokens).toBe(7);
  });

  it('plans a video through the same dispatch as a picked video model', async () => {
    const { manager, videoProjects } = setup();
    const answer = await refusing(manager, 'make a video about rain');
    expect(videoProjects.dispatch).toHaveBeenCalledOnce();
    expect(answer.content).toBe(`Your video is planned.\n\n${REST}`);
    expect(answer.mediaGenerations).toEqual([PROJECT]);
  });

  it('says a credit refusal instead of "no tool"', async () => {
    gateway.startMedia.mockResolvedValue({ ok: false, reason: 'PAYMENT', status: 402 });
    const answer = await refusing(setup().manager, 'draw me a picture of a red fox');
    expect(answer.content).toMatch(/credit/iu);
    expect(answer.mediaGenerations).toBeUndefined();
  });

  it('makes nothing again when the turn is run again', async () => {
    const { manager } = setup();
    await runAsChargedTurn(claims, 'turn-refused', async () => {
      const first = await refusing(manager, 'draw me a picture of a fox');
      const second = await refusing(manager, 'draw me a picture of a fox');
      expect(second.mediaGenerations).toEqual(first.mediaGenerations);
    });
    expect(gateway.startMedia).toHaveBeenCalledOnce();
  });

  it.each([
    ['an ordinary question', 'why is the sky blue?', ChatSurface.CHAT],
    ['a Compare lane', 'draw me a picture of a red fox', ChatSurface.COMPARE],
  ])('%s keeps the plain answer', async (_name, text, surface) => {
    const answer = await refusing(setup().manager, text, surface);
    expect(gateway.startMedia).not.toHaveBeenCalled();
    expect(answer.content).toBe(NO_TOOL);
  });
});

it('a model writing beside the media is never handed media tools again', () => {
  expect(besideMediaContext(context('draw a fox')).mediaToolsHandled).toBe(true);
});

describe('a Compare lane that times out after its media was made', () => {
  type Lane = (...args: unknown[]) => Promise<ParallelModelResponse>;

  /** A lane whose model calls the picture tool and then writes nothing until the deadline. */
  async function timedOutLane(makes: boolean) {
    const { manager: loop } = setup();
    const streamModelForLane = vi.fn(
      async (
        _provider: string,
        _model: string,
        laneContext: AssembledContext,
        _start: number,
        _settings: undefined,
        stream: StreamContext,
      ): Promise<LlmResponse> => {
        const hang = new Promise<LlmResponse>((_resolve, reject) => {
          stream.abortSignal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
        });
        if (!makes) return hang;
        const toolName = MEDIA_TOOL_NAME.get(MediaKind.IMAGE) ?? '';
        let rounds = 0;
        return loop.run({
          context: {
            ...laneContext,
            platformSurface: ChatSurface.COMPARE,
            callAbortSignal: stream.abortSignal,
          },
          executionOptions: undefined,
          callModel: () => {
            rounds += 1;
            return rounds > 1
              ? hang
              : Promise.resolve({
                  content: '',
                  provider: 'GEMINI',
                  model: 'gemini-x',
                  toolCalls: [
                    {
                      callId: 'c1',
                      nativeName: toolName,
                      toolName,
                      toolVersion: '1',
                      operation: 'generate',
                      targetId: 'clawai-media',
                      arguments: { prompt: 'a red fox' },
                    },
                  ],
                } as unknown as LlmResponse);
          },
          planRefusal: () => ({ content: 'upgrade' }) as LlmResponse,
        });
      },
    );
    const manager = new ParallelExecutionManager(
      { streamModelForLane } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const inside = manager as unknown as {
      executeWithTimeout: Lane;
      buildParallelMessageContent: (response: ParallelModelResponse) => string;
    };
    const lane = await inside.executeWithTimeout.call(
      manager,
      { provider: 'GEMINI', model: 'gemini-x' },
      context('draw me a picture of a red fox'),
      undefined,
      'group-1',
      'thread-1',
      undefined,
    );
    return { lane, stored: inside.buildParallelMessageContent(lane) };
  }

  it('keeps the finished card, says the lane ran out of time, and starts it only once', async () => {
    const { lane, stored } = await timedOutLane(true);
    expect(lane.status).toBe('timeout');
    expect(lane.mediaGenerations).toHaveLength(1);
    // A deadline is not a Stop: the user asked for nothing to stop.
    expect(lane.content).not.toBe(MEDIA_STOPPED_TEXT);
    expect(lane.content).toBe(MEDIA_LANE_TIMED_OUT_TEXT);
    expect(stored).toBe(MEDIA_LANE_TIMED_OUT_TEXT);
    expect(gateway.startMedia).toHaveBeenCalledOnce();
    expect(gateway.cancelMedia).not.toHaveBeenCalled();
  });

  it('a lane that made nothing is a plain timeout', async () => {
    const { lane, stored } = await timedOutLane(false);
    expect(lane.mediaGenerations).toBeUndefined();
    expect(lane.content).toBe('');
    expect(stored).toMatch(/^Error: /u);
  });
});
