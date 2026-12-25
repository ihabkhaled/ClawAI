import { RoutingMode } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { currentCreditTurn } from '../../utilities/credit-turn.utility';
import { ChatMessagesService } from '../chat-messages.service';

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
    ['AUTO routing', { provider: undefined, model: undefined }, false],
    ['a research send', { researchMode: 'SEARCH' }, false],
  ])('a send with %s', async (_label, over, expected) => {
    await expect(run('createMessage', send(over))).resolves.toBe(expected);
  });

  it.each([
    [RoutingMode.MANUAL_MODEL, undefined, true],
    [RoutingMode.AUTO, undefined, false],
    [RoutingMode.MANUAL_MODEL, { kind: 'FILE' }, false],
  ])('a routed turn in %s', async (routingMode, turnIntent, expected) => {
    await expect(run('handleMessageRouted', [{ routingMode, turnIntent }])).resolves.toBe(expected);
  });
});
