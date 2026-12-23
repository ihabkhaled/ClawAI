import { CachedSettingsReader } from '@claw/shared-settings';
import { FileErrorCode } from '@claw/shared-types';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FileStillRunningError } from '../../../common/errors';
import { ChatExecutionManager } from '../../chat-messages/managers/chat-execution.manager';
import { RuntimeV2LoopManager } from '../../chat-messages/managers/runtime-v2-loop.manager';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import { TurnRunStore } from '../../chat-messages/repositories/turn-run.store';
import { ChatMessagesService } from '../../chat-messages/services/chat-messages.service';
import { NarrationService } from '../../chat-messages/services/narration.service';
import type { MessageRoutedData } from '../../chat-messages/types/execution.types';
import type { FileHoldRequest, FileRenderBody } from '../../chat-messages/types/file-render.types';
import { renderWithAllowance } from '../../chat-messages/utilities/file-allowance.utility';
import { fileLimitResponse } from '../../chat-messages/utilities/file-format.utility';
import { runAsChargedTurn } from '../../chat-messages/utilities/turn-charge.utility';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnManager } from '../managers/file-turn.manager';
import { reply } from '../utilities/file-turn-outcome.utility';
import { failureText, fileTurnReply } from '../utilities/file-turn-reply.utility';

/**
 * A chat-service that restarts in the middle of a file turn: the broker delivers the turn again, and
 * it ends with the file or an honest word. Never "already handled", never two files.
 */
const body: FileRenderBody = {
  prompt: 'epub',
  content: '# Notes',
  format: 'EPUB',
  provider: 'CLAW',
  model: 'file-turn',
  userId: 'user-1',
};
const input: Omit<FileHoldRequest, 'userId'> & { body: FileRenderBody } = {
  feature: 'FILE_TRANSFORM',
  slot: { userMessageId: 'row-1', operationIndex: 0, regenerateCounter: 0 },
  locale: 'de',
  body,
};

function services(held: Record<string, unknown>, earlier: string | null | Error = null) {
  const events: string[] = [];
  const access = {
    reserveFeature: vi.fn(async (..._call: unknown[]) => ({
      allowed: true as const,
      reservationId: 'slot-1',
      existing: null,
      ...held,
    })),
    settleFeature: vi.fn(async (..._call: unknown[]) => {}),
    keepFeatureLease: vi.fn((..._call: unknown[]) => {
      events.push('lease kept');
      return () => events.push('lease ended');
    }),
  };
  const renderer = {
    generate: vi.fn(async (_body: FileRenderBody) => {
      events.push('job sent');
      return 'gen-new';
    }),
    findByReservation: vi.fn(async (..._call: unknown[]) => {
      if (earlier instanceof Error) {
        throw earlier;
      }
      return earlier;
    }),
  };
  const render = () => renderWithAllowance(access as never, renderer, input);
  return { access, renderer, render, events };
}

describe('the slot of a turn that is delivered again', () => {
  it.each([
    ['whose first run died after the job was accepted', { takenOver: true, leaseSeconds: 120 }],
    ['whose file was already counted', { existing: 'CONSUMED' }],
    ['whose job is still at work', { existing: 'RESERVED', leaseSeconds: 90 }],
  ])('a turn %s gets that file', async (_name, held) => {
    const { render, renderer, access } = services(held, 'gen-first');

    await expect(render()).resolves.toEqual({ state: 'MADE', generationId: 'gen-first' });
    expect(renderer.findByReservation).toHaveBeenCalledWith('slot-1', 'user-1');
    expect(renderer.generate).not.toHaveBeenCalled();
    expect(access.settleFeature).not.toHaveBeenCalled();
  });

  it('a first run that died before any job is done again, under its own slot', async () => {
    const { render, renderer } = services({ takenOver: true, leaseSeconds: 120 });

    await expect(render()).resolves.toEqual({ state: 'MADE', generationId: 'gen-new' });
    expect(renderer.generate).toHaveBeenCalledExactlyOnceWith({
      ...body,
      reservationId: 'slot-1',
      reservationFeature: 'FILE_TRANSFORM',
    });
  });

  it.each([
    ['until the lease of a run that is alive can end', { leaseSeconds: 90 }, null, 90_000],
    ['a little when nobody can say whether it is alive', { leaseSeconds: null }, null, 15_000],
    ['when the job cannot be looked up', { leaseSeconds: 90 }, new Error('down'), 90_000],
  ])('waits %s, and never says it was handled', async (_name, held, earlier, waitMs) => {
    const { render, renderer } = services({ existing: 'RESERVED', ...held }, earlier);

    const error = await render().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(FileStillRunningError);
    expect(error).toMatchObject({
      retryAfterMs: waitMs,
      notFinished: FILE_TURN_REPLIES.de.notFinished,
    });
    expect(renderer.generate).not.toHaveBeenCalled();
  });

  it('says the run is alive until the job is accepted', async () => {
    const { render, access, events } = services({ leaseSeconds: 120 });

    await render();

    const owner = access.reserveFeature.mock.calls.at(0)?.at(3);
    expect(access.keepFeatureLease).toHaveBeenCalledWith('slot-1', owner, 120);
    expect(events).toEqual(['lease kept', 'job sent', 'lease ended']);
  });

  it('a cut answer is not a failure when the job was accepted', async () => {
    const { render, renderer, access } = services({}, 'gen-accepted');
    renderer.generate.mockRejectedValue(new Error('socket hang up'));

    await expect(render()).resolves.toEqual({ state: 'MADE', generationId: 'gen-accepted' });
    expect(access.settleFeature).not.toHaveBeenCalled();
  });

  it('a job nobody took gives the slot back as a failure, by the run that holds it', async () => {
    const { render, renderer, access } = services({ leaseSeconds: 120 });
    renderer.generate.mockRejectedValue(new Error('refused'));

    await expect(render()).resolves.toEqual({ state: 'FAILED' });
    const owner = access.reserveFeature.mock.calls.at(0)?.at(3);
    expect(access.settleFeature.mock.calls).toEqual([['slot-1', 'RELEASE', { leaseOwner: owner }]]);
  });
});

describe('a routed turn that is delivered again', () => {
  const routed: MessageRoutedData = {
    messageId: 'row-1',
    threadId: 'thread-1',
    selectedProvider: 'CLAW',
    selectedModel: 'file-turn',
    routingMode: 'AUTO',
    timestamp: '2026-12-22T10:00:00.000Z',
    fileTurnOnly: true,
  };
  const running = new FileStillRunningError(60_000, FILE_TURN_REPLIES.en.notFinished);
  const handle = vi.fn();
  const create = vi.fn(async (row: Record<string, unknown>) => ({ id: 'answer-1', ...row }));
  const hasAnswerSince = vi.fn(async () => false);
  const begin = vi.fn(
    async (_key: string): Promise<(() => Promise<void>) | null> =>
      async () => {},
  );
  let service: ChatMessagesService;

  const inert = (): object =>
    new Proxy({}, { get: (_t, key) => (key === 'then' ? undefined : vi.fn(async () => {})) });

  beforeEach(async () => {
    vi.clearAllMocks();
    handle.mockReset();
    hasAnswerSince.mockReset().mockResolvedValue(false);
    const row = { id: 'row-1', role: 'USER', content: 'epub', createdAt: new Date(), metadata: {} };
    const module = await Test.createTestingModule({
      providers: [
        ChatMessagesService,
        { provide: FileTurnManager, useValue: { handle } },
        {
          provide: CachedSettingsReader,
          useValue: { get: (setting: { default: unknown }) => setting.default },
        },
        { provide: NarrationService, useValue: { append: vi.fn(), read: async () => [] } },
        { provide: TurnRunStore, useValue: { begin } },
        { provide: RuntimeV2LoopManager, useValue: { tryHandleRouted: async () => false } },
        {
          provide: ChatThreadsRepository,
          useValue: {
            findById: async () => ({ id: 'thread-1', userId: 'u1', title: 'Files' }),
            update: vi.fn(),
          },
        },
        {
          provide: ChatMessagesRepository,
          useValue: { create, hasAnswerSince, findRecentByThreadId: async () => [row] },
        },
      ],
    })
      .useMocker(() => inert())
      .compile();
    service = module.get(ChatMessagesService);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the run that is alive and then hands over its file', async () => {
    handle.mockRejectedValueOnce(running);
    handle.mockResolvedValueOnce(
      reply(fileTurnReply('Your file.', 0, { deliveredFileIds: ['made-1'] })),
    );

    const turn = service['onMessageRouted'](routed);
    await vi.advanceTimersByTimeAsync(59_000);
    // Not an error, and not an answer yet.
    expect(create).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    await turn;

    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls.at(0)?.at(0)).toMatchObject({
      content: 'Your file.',
      metadata: { deliveredFileIds: ['made-1'] },
    });
  });

  it('never runs beside a delivery that is alive, on any replica: one answer', async () => {
    // The broker dropped the connection: the first run goes on, and the turn comes a second time.
    const keys = new Map<string, string>();
    begin.mockImplementation(async (key: string) => {
      if (keys.has(key)) {
        return null;
      }
      keys.set(key, 'mine');
      return async () => {
        keys.delete(key);
      };
    });
    hasAnswerSince.mockImplementation(async () => create.mock.calls.length > 0);
    handle.mockImplementation(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 15_000);
      });
      return reply(fileTurnReply('Your file.', 0));
    });

    const both = [service['onMessageRouted'](routed), service['onMessageRouted'](routed)];
    await vi.advanceTimersByTimeAsync(60_000);
    await Promise.all(both);

    expect(handle).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
    expect(keys.size).toBe(0);
  });

  it('says nothing more when the other run answered meanwhile', async () => {
    handle.mockRejectedValue(running);
    hasAnswerSince.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    const turn = service['onMessageRouted'](routed);
    await vi.advanceTimersByTimeAsync(61_000);
    await turn;

    expect(handle).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
  });

  it('ends with an honest word when that run never ends', async () => {
    handle.mockRejectedValue(running);

    const turn = service['onMessageRouted'](routed);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    await turn;

    expect(create).toHaveBeenCalledOnce();
    expect(create.mock.calls.at(0)?.at(0)).toMatchObject({
      role: 'ASSISTANT',
      content: FILE_TURN_REPLIES.en.notFinished,
    });
  });

  it('a file send whose work vanished is answered, never given to a model nobody picked', async () => {
    handle.mockResolvedValue({ kind: 'NONE', fileIds: [] });

    await service['onMessageRouted'](routed);

    expect(create.mock.calls.at(0)?.at(0)).toMatchObject({
      content: FILE_TURN_REPLIES.en.notFinished,
    });
  });
});

describe('the once-per-turn guard of paid generations', () => {
  it.each([
    ['FILE_GENERATION', true],
    ['IMAGE_OPENAI', false],
  ])('%s of a turn cut by a restart may be asked again: %s', async (provider, may) => {
    const claims = { claim: async () => false };
    const chokepoint = Object.create(ChatExecutionManager.prototype) as {
      reservePaygHold: (args: object) => Promise<unknown>;
    };
    const held = runAsChargedTurn(claims as never, 'row-1:t', () =>
      chokepoint.reservePaygHold({ provider, requestedMax: 1 }),
    );

    await (may
      ? expect(held).resolves.toMatchObject({ metered: false })
      : expect(held).rejects.toMatchObject({ code: 'RUN_INTERRUPTED' }));
  });
});

describe('a conversion that finished and whose answer was lost', () => {
  it('is not told as a source file that is gone', () => {
    const lost = failureText(FileErrorCode.EXPIRED, 'en', { reason: 'already_finished' });

    expect(lost).toBe(FILE_TURN_REPLIES.en.notFinished);
    expect(failureText(FileErrorCode.EXPIRED, 'en')).not.toBe(lost);
  });
});

describe('a refusal that is not the plan', () => {
  it('too many failed files never reads as "today is used up"', () => {
    const daily = fileLimitResponse({ used: 5, limit: 5, window: 'DAY' }, 0, false);
    const hourly = fileLimitResponse({ used: 30, limit: 30, window: 'HOUR' }, 0, false);

    expect(daily.content).toContain('tomorrow');
    expect(hourly.content).toMatch(/last hour/u);
    expect(hourly.content).not.toMatch(/tomorrow|\{/u);
    expect(hourly.fileLimit).toMatchObject({ window: 'HOUR' });
  });
});
