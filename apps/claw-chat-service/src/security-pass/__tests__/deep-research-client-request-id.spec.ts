import { randomUUID } from 'node:crypto';

import { describe, expect, it, vi } from 'vitest';

import { DeepResearchStartManager } from '../../modules/chat-messages/managers/deep-research-start.manager';
import { DeepResearchIdPart } from '../../modules/chat-messages/enums/deep-research-start-kind.enum';
import { derivedId } from '../../modules/chat-messages/utilities/deep-research-derived-id.utility';
import { createMessageSchema } from '../../modules/chat-messages/dto/create-message.dto';

/**
 * Security pass (rule 69), threat 3: `clientRequestId` makes a retry land on the same rows. It must not let one
 * user reach, replay or collide with another user's message, nor choose a stored message id.
 */
describe('clientRequestId', () => {
  it('is a UUID, so it cannot carry a message id of its own choosing', () => {
    const base = { content: 'hello there', provider: 'p', model: 'm' };
    const ok = createMessageSchema.safeParse({ ...base, clientRequestId: randomUUID() });
    const bad = createMessageSchema.safeParse({ ...base, clientRequestId: 'chat:someone-else' });
    expect(bad.success).toBe(false);
    expect(
      ok.success || ok.error.issues.every((issue) => issue.path[0] !== 'clientRequestId'),
    ).toBe(true);
  });

  it('two users sending the same request id get different message ids', () => {
    const request = randomUUID();
    for (const part of [DeepResearchIdPart.USER, DeepResearchIdPart.ASSISTANT]) {
      expect(derivedId('user-a', request, part)).not.toBe(derivedId('user-b', request, part));
    }
    expect(derivedId('user-a', request, DeepResearchIdPart.USER)).not.toBe(
      derivedId('user-a', request, DeepResearchIdPart.ASSISTANT),
    );
    expect(derivedId('user-a', request, DeepResearchIdPart.USER)).toBe(
      derivedId('user-a', request, DeepResearchIdPart.USER),
    );
  });

  it('a replay finds only the caller own message in the same chat', async () => {
    const request = randomUUID();
    const mine = derivedId('user-a', request, DeepResearchIdPart.USER);
    const store = new Map([[mine, { id: mine, threadId: 'thread-a' }]]);
    const messages = { findById: vi.fn((id: string) => Promise.resolve(store.get(id) ?? null)) };
    const manager = new DeepResearchStartManager(
      {} as never,
      {} as never,
      messages as never,
      {} as never,
      {} as never,
    );
    const replayOf = (userId: string, threadId: string): Promise<unknown> =>
      manager.replayOf({ userId, threadId, clientRequestId: request } as never);
    expect(await replayOf('user-a', 'thread-a')).not.toBeNull();
    expect(await replayOf('user-b', 'thread-a')).toBeNull();
    expect(await replayOf('user-a', 'thread-other')).toBeNull();
  });
});
