import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MEDIA_BESIDE_ANSWER_NOTE, MEDIA_TOOL_NAME } from '../constants/media-tools.constants';
import { MediaKind } from '../enums/media-kind.enum';
import { CandidateChainManager } from '../managers/candidate-chain.manager';
import { MediaToolLoopManager } from '../managers/media-tool-loop.manager';
import type { VideoProjectDispatchManager } from '../managers/video-project-dispatch.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import type { TurnChargeClaims } from '../types/turn-charge.types';
import { runAsChargedTurn } from '../utilities/turn-charge.utility';

const gateway = vi.hoisted(() => ({
  startMedia: vi.fn(),
  awaitMedia: vi.fn(),
  cancelMedia: vi.fn(),
}));
vi.mock('../utilities/media-gateway.utility', () => gateway);

const PROJECT = { kind: MediaKind.VIDEO_PROJECT, id: 'vp-1', status: 'in_progress', prompt: 'p' };

function context(text: string): AssembledContext {
  return {
    userId: 'user-1',
    systemPrompt: '',
    threadMessages: [{ id: 'um-1', threadId: 'th-1', role: 'USER', content: text, metadata: null }],
    memories: [],
    contextPackItems: [],
    fileContents: [],
    workspaceCitations: [],
  } as unknown as AssembledContext;
}

function setup(plan = true) {
  const accessControl = {
    hasPlanFeatureFor: vi.fn().mockResolvedValue(plan),
  } as unknown as AccessControlService;
  const videoProjects = {
    dispatch: vi.fn().mockResolvedValue({
      content: 'Your video is planned.',
      provider: 'OLLAMA',
      model: 'deepseek',
      mediaGenerations: [PROJECT],
    }),
    fromToolCall: vi.fn((_context: unknown, args: { kind: MediaKind }) =>
      Promise.resolve(
        args.kind === MediaKind.VIDEO
          ? { outcome: { content: '{}', isError: false }, generations: [PROJECT] }
          : undefined,
      ),
    ),
  };
  const manager = new MediaToolLoopManager(
    accessControl,
    undefined,
    undefined,
    undefined,
    undefined,
    videoProjects as unknown as VideoProjectDispatchManager,
  );
  const direct = (text: string) =>
    manager.answerWithoutTools({
      context: context(text),
      provider: 'OLLAMA',
      model: 'deepseek',
      startTime: Date.now(),
    });
  return { manager, videoProjects, direct };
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

describe('a backup model that gets no media tools', () => {
  it('makes the asked picture itself', async () => {
    const answer = await setup().direct('draw me a picture of a red fox');
    expect(answer?.mediaGenerations).toHaveLength(1);
    expect(answer?.content.trim()).not.toBe('');
  });

  it('plans the asked video through the same dispatch as a picked video model', async () => {
    const { direct, videoProjects } = setup();
    const answer = await direct('make a video about rain');
    expect(videoProjects.dispatch).toHaveBeenCalledOnce();
    expect(answer?.content).toBe('Your video is planned.');
    expect(answer?.mediaGenerations).toEqual([PROJECT]);
  });

  it('shows the plan notice and makes nothing when the plan has no media', async () => {
    const answer = await setup(false).direct('draw me a picture of a red fox');
    expect(gateway.startMedia).not.toHaveBeenCalled();
    expect(answer?.mediaGenerations).toBeUndefined();
    expect(answer?.content.trim()).not.toBe('');
  });

  it('says it plainly when the maker refuses for credit', async () => {
    gateway.startMedia.mockResolvedValue({ ok: false, reason: 'PAYMENT', status: 402 });
    const answer = await setup().direct('draw me a picture of a red fox');
    expect(answer?.content).toMatch(/credit/iu);
    expect(answer?.mediaGenerations).toBeUndefined();
  });

  it('leaves an ordinary question to the model', async () => {
    await expect(setup().direct('why is the sky blue?')).resolves.toBeUndefined();
    expect(gateway.startMedia).not.toHaveBeenCalled();
  });
});

describe('a turn that belongs to an app or a tool step', () => {
  it.each([
    ['an attached app', { pluginRefs: [{ installId: 'i-1', label: 'Slack' }] }],
    ['a running tool loop', { toolTurns: [{ calls: [], results: [], assistantText: '' }] }],
  ])('leaves %s to the model', async (_name, extra) => {
    const { manager } = setup();
    const asked = context('draw me a picture of a fox and post it to my Slack');
    const turn = { ...asked, ...extra } as unknown as AssembledContext;
    await expect(
      manager.answerWithoutTools({ context: turn, provider: 'OLLAMA', model: 'm', startTime: 0 }),
    ).resolves.toBeUndefined();
    expect(gateway.startMedia).not.toHaveBeenCalled();
  });
});

describe('media is made at most once per turn, also when the turn is run again', () => {
  const claims = { claim: vi.fn().mockResolvedValue(true) } as unknown as TurnChargeClaims;
  const call = (kind: MediaKind): NormalizedToolCall => ({
    callId: 'c1',
    nativeName: MEDIA_TOOL_NAME.get(kind) ?? '',
    toolName: MEDIA_TOOL_NAME.get(kind) ?? '',
    toolVersion: '1',
    operation: 'generate',
    targetId: 'clawai-media',
    arguments: { prompt: 'a red fox' },
  });

  function run(manager: MediaToolLoopManager, kind: MediaKind, text: string) {
    const replies = [
      { content: '', provider: 'GEMINI', model: 'm', toolCalls: [call(kind)] },
      { content: 'Done.', provider: 'GEMINI', model: 'm' },
    ] as unknown as LlmResponse[];
    return manager.run({
      context: context(text),
      executionOptions: undefined,
      callModel: () => Promise.resolve(replies.shift() as LlmResponse),
      planRefusal: () => ({ content: 'upgrade' }) as LlmResponse,
    });
  }

  it.each([
    [MediaKind.IMAGE, 'draw me a picture of a fox'],
    [MediaKind.AUDIO, 'read this sentence aloud as audio'],
    [MediaKind.VIDEO, 'make a video about foxes'],
  ])('%s: the second run attaches the first one and starts nothing', async (kind, text) => {
    const { manager, videoProjects } = setup();
    await runAsChargedTurn(claims, `turn-${kind}`, async () => {
      const first = await run(manager, kind, text);
      const second = await run(manager, kind, text);
      expect(second.mediaGenerations).toEqual(first.mediaGenerations);
    });
    const made = kind === MediaKind.VIDEO ? videoProjects.fromToolCall : gateway.startMedia;
    expect(made).toHaveBeenCalledOnce();
  });

  it('is not made again by a backup without tools', async () => {
    const { manager, videoProjects } = setup();
    await runAsChargedTurn(claims, 'turn-backup', async () => {
      await run(manager, MediaKind.VIDEO, 'make a video about foxes');
      const backup = await manager.answerWithoutTools({
        context: context('make a video about foxes'),
        provider: 'OLLAMA',
        model: 'deepseek',
        startTime: Date.now(),
      });
      expect(backup?.mediaGenerations).toEqual([PROJECT]);
    });
    expect(videoProjects.dispatch).not.toHaveBeenCalled();
  });

  it('is new again for a regenerate, which is a new turn', async () => {
    const { manager } = setup();
    for (const turn of ['t-1', 't-2']) {
      await runAsChargedTurn(claims, turn, () =>
        run(manager, MediaKind.IMAGE, 'draw me a picture of a fox'),
      );
    }
    expect(gateway.startMedia).toHaveBeenCalledTimes(2);
  });

  it('is not made again when a restarted service is handed the same turn', async () => {
    const taken = { claim: vi.fn().mockResolvedValue(false) } as unknown as TurnChargeClaims;
    await runAsChargedTurn(taken, 'turn-again', () =>
      run(setup().manager, MediaKind.IMAGE, 'draw me a picture of a fox'),
    );
    expect(gateway.startMedia).not.toHaveBeenCalled();
  });

  it('says "already made", not "could not make it", to that restarted turn', async () => {
    const taken = { claim: vi.fn().mockResolvedValue(false) } as unknown as TurnChargeClaims;
    const answer = await runAsChargedTurn(taken, 'turn-told', () =>
      setup().direct('draw me a picture of a fox'),
    );
    expect(answer?.content).toMatch(/already/iu);
  });

  it('makes no separate voice-over for a video turn', async () => {
    const { manager } = setup();
    const turn = {
      ...context('make a video about foxes with a voice over'),
      turnIntent: { kind: 'VIDEO', source: 'MODEL', confidence: 0.99 },
    } as unknown as AssembledContext;
    const replies = [
      {
        content: '',
        toolCalls: [call(MediaKind.VIDEO), { ...call(MediaKind.AUDIO), callId: 'c2' }],
      },
      { content: 'Done.' },
    ] as unknown as LlmResponse[];
    const answer = await manager.run({
      context: turn,
      executionOptions: undefined,
      callModel: () => Promise.resolve(replies.shift() as LlmResponse),
      planRefusal: () => ({ content: 'upgrade' }) as LlmResponse,
    });
    expect(gateway.startMedia).not.toHaveBeenCalled();
    expect(answer.mediaGenerations).toEqual([PROJECT]);
  });
});

describe('the candidate chain', () => {
  function chain() {
    const invoke = vi
      .fn()
      .mockResolvedValue({ content: 'no tool here', finishReason: 'cancelled' });
    const direct = vi.fn().mockResolvedValue({ content: 'made', mediaGenerations: [PROJECT] });
    const manager = new CandidateChainManager({
      logger: new Logger('t'),
      invokeProviderWithProgress: invoke,
      mediaWithoutTools: direct,
    } as never);
    const run = (index: number, provider: string) =>
      (
        manager as unknown as {
          runCandidate: (args: unknown) => Promise<unknown>;
        }
      ).runCandidate({
        candidate: { provider, model: 'deepseek-v4' },
        candidateIndex: index,
        candidates: [],
        payload: { messageId: 'm' },
        context: context('make a video'),
        executionContext: context('make a video'),
        executionOptions: { fastPathEnabled: false },
        startTime: Date.now(),
      });
    return { run, invoke, direct };
  }

  const written = { content: 'Here is your marketing plan.', finishReason: 'cancelled' };
  const asked = (invoke: ReturnType<typeof vi.fn>): string =>
    (invoke.mock.calls[0]?.[1] as AssembledContext).systemPrompt ?? '';

  it('keeps the card and still lets the backup write the rest of the request', async () => {
    const { run, invoke, direct } = chain();
    invoke.mockResolvedValue(written);
    const outcome = (await run(1, 'OLLAMA')) as { response: LlmResponse };
    expect(direct).toHaveBeenCalledOnce();
    expect(invoke).toHaveBeenCalledOnce();
    expect(asked(invoke)).toContain(MEDIA_BESIDE_ANSWER_NOTE);
    expect(outcome.response.content).toBe('made\n\nHere is your marketing plan.');
    expect(outcome.response.mediaGenerations).toEqual([PROJECT]);
  });

  it('keeps the card when the backup then fails', async () => {
    const { run, invoke } = chain();
    invoke.mockRejectedValue(new Error('provider down'));
    const outcome = (await run(1, 'OLLAMA')) as { kind: string; response: LlmResponse };
    expect(outcome.kind).toBe('success');
    expect(outcome.response.mediaGenerations).toEqual([PROJECT]);
  });

  it('asks no model after a plan refusal', async () => {
    const { run, invoke, direct } = chain();
    direct.mockResolvedValue({ content: 'upgrade', planFeatureRefusal: { feature: 'x' } });
    await run(1, 'OLLAMA');
    expect(invoke).not.toHaveBeenCalled();
  });

  it.each([
    [0, 'OLLAMA'],
    [1, 'GEMINI'],
  ])('leaves candidate %i on %s to the model', async (index, provider) => {
    const { run, invoke, direct } = chain();
    await run(index, provider);
    expect(direct).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledOnce();
  });
});
