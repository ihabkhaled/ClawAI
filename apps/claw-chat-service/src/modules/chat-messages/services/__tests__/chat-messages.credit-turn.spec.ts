import { RoutingMode } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { currentCreditTurn } from '../../utilities/credit-turn.utility';
import { ChatMessagesService } from '../chat-messages.service';
import { RoutingMode as StoredMode } from '../../../../generated/prisma';

// Which turns may be paid from bought credit: a plain send and its answer, with a model the user picked.
const run = async (method: 'createMessage' | 'handleMessageRouted', args: unknown[]) => {
  const seen = vi.fn();
  const service = Object.create(ChatMessagesService.prototype) as Record<string, unknown>;
  const inner = method === 'createMessage' ? 'createTurn' : 'answerTurn';
  service[inner] = vi.fn(async () => seen(currentCreditTurn() !== undefined));
  await Reflect.apply(service[method] as (...a: unknown[]) => Promise<void>, service, args);
  return seen.mock.calls[0]?.[0];
};

const send = (over: Record<string, unknown>) => [
  'u1',
  { threadId: 't', content: 'hi', provider: 'GEMINI', model: 'm', ...over },
  'token',
];

describe('ChatMessagesService and bought credit', () => {
  it.each([
    ['a picked model', {}, true],
    ['AUTO research, which the plan gate then turns off', { researchMode: 'AUTO' }, true],
    ['AUTO routing', { provider: undefined, model: undefined }, true],
    ['a research send', { researchMode: 'SEARCH' }, false],
  ])('a send with %s', async (_label, over, expected) => {
    await expect(run('createMessage', send(over))).resolves.toBe(expected);
  });

  it.each([
    [RoutingMode.MANUAL_MODEL, undefined, true],
    [RoutingMode.AUTO, undefined, true],
    [RoutingMode.LOCAL_ONLY, undefined, false],
    [RoutingMode.PRIVACY_FIRST, undefined, false],
    [RoutingMode.MANUAL_MODEL, { kind: 'FILE' }, false],
  ])('a routed turn in %s', async (routingMode, turnIntent, expected) => {
    await expect(run('handleMessageRouted', [{ routingMode, turnIntent }])).resolves.toBe(expected);
  });

  // The thread and the answered row decide the mode, not only the request.
  const regenerate = async (
    dto: Record<string, unknown>,
    storedMode: StoredMode,
  ): Promise<boolean | undefined> => {
    const seen = vi.fn();
    const service = Object.assign(Object.create(ChatMessagesService.prototype), {
      logger: { log: vi.fn() },
      chatMessagesRepository: { findById: vi.fn(async () => ({ id: 'm1', threadId: 't' })) },
      ownedThreadForReview: vi.fn(async () => ({
        preferredProvider: null,
        preferredModel: null,
      })),
      noteOldEngineUse: vi.fn(),
      resolveRegenerationTarget: vi.fn(async () => ({ id: 'u', routingMode: storedMode })),
      rerunDeepResearch: vi.fn(async () => {
        expect(currentCreditTurn()).toBeUndefined();
        return false;
      }),
      refuseDeepResearchRerun: vi.fn(),
      publishRegeneration: vi.fn(async () => seen(currentCreditTurn() !== undefined)),
    }) as ChatMessagesService;
    await service.regenerateMessage('m1', 'u1', dto);
    return seen.mock.calls[0]?.[0] as boolean | undefined;
  };

  it.each([
    [{}, StoredMode.AUTO, true],
    [{}, StoredMode.MANUAL_MODEL, true],
    [{ routingMode: StoredMode.AUTO }, StoredMode.LOCAL_ONLY, true],
    [{}, StoredMode.LOCAL_ONLY, false],
    [{}, StoredMode.COST_SAVER, false],
  ])('a regenerate with %o of a %s turn', async (dto, storedMode, expected) => {
    await expect(regenerate(dto, storedMode)).resolves.toBe(expected);
  });

  // A send with no mode of its own takes the thread's, so it is checked once that is known.
  const sendInThread = async (threadMode: StoredMode): Promise<unknown> => {
    const service = Object.assign(Object.create(ChatMessagesService.prototype), {
      logger: { log: vi.fn(), debug: vi.fn() },
      getThreadForMessage: vi.fn(async () => ({ routingMode: threadMode })),
      noteOldEngineUse: vi.fn(),
      logResolvedRouting: vi.fn(),
      markPasswordReply: vi.fn(async (dto: unknown) => dto),
      assertSendAccess: vi.fn(async () => {
        const turn = currentCreditTurn();
        if (turn) {
          turn.carried = true;
        }
        return null;
      }),
      reportPastedLinks: vi.fn(),
      resolveQuotes: vi.fn(async () => undefined),
      openTurn: vi.fn(async () => ({ id: 'row' })),
      buildCreatedPublisher: vi.fn(async () => vi.fn()),
      isPlainSend: vi.fn(async () => true),
    }) as ChatMessagesService;
    return service.createMessage('u1', { threadId: 't', content: 'hi' }, 'token');
  };

  it.each([StoredMode.LOCAL_ONLY, StoredMode.PRIVACY_FIRST, StoredMode.COST_SAVER])(
    'refuses a carried send that the thread routes by %s, before anything is stored',
    async (mode) => {
      await expect(sendInThread(mode)).rejects.toMatchObject({ code: 'PLAN_TRIAL_EXPIRED' });
    },
  );

  it('keeps a carried send on an AUTO thread', async () => {
    await expect(sendInThread(StoredMode.AUTO)).resolves.toMatchObject({ id: 'row' });
  });
});
