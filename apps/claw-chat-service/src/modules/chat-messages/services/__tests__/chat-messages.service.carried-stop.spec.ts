import { describe, expect, it, vi } from 'vitest';

import { ChatMessagesService } from '../chat-messages.service';

// A Stop that nothing used up belongs to the turn it was pressed in. The next message the user sends,
// edits or regenerates must start with it gone, whatever else that message does after.

const THREAD = { id: 't1', userId: 'u1' };

function setup() {
  const order: string[] = [];
  const forgetCarriedStop = vi.fn(async () => {
    order.push('forget');
  });
  const replaceRun = vi.fn(async () => {
    order.push('replace');
  });
  const publish = vi.fn(async () => {
    order.push('publish');
  });
  const stored = { id: 'm1', threadId: 't1', role: 'USER', content: 'make a pdf', metadata: null };
  const service = Object.assign(Object.create(ChatMessagesService.prototype), {
    streamCancellation: { forgetCarriedStop, replaceRun },
    rabbitMQService: { publish },
    chatStreamService: { emitRequestAccepted: vi.fn() },
    narration: { reset: vi.fn(async () => Promise.resolve()) },
    chatMessagesRepository: { findById: vi.fn(async () => stored) },
    chatThreadsRepository: { findById: vi.fn(async () => THREAD) },
    logger: { log: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    assertThreadReviewAccess: vi.fn(async () => Promise.resolve()),
    storeUserMessage: vi.fn(async () => {
      order.push('store');
      return stored;
    }),
    markZeroRetentionTurn: vi.fn(async () => Promise.resolve()),
    logMessageCreated: vi.fn(),
  }) as unknown as {
    openTurn: (...args: unknown[]) => Promise<unknown>;
    editAndRerunMessage: (...args: unknown[]) => Promise<unknown>;
    regenerateMessage: (...args: unknown[]) => Promise<unknown>;
    publishRerun: (...args: unknown[]) => Promise<unknown>;
  };
  return { service, forgetCarriedStop, replaceRun, order };
}

describe('a Stop nothing used up', () => {
  it('is forgotten before a new message is stored', async () => {
    const { service, forgetCarriedStop, order } = setup();

    await service.openTurn(
      'u1',
      { threadId: 't1', content: 'make a pdf' },
      'AUTO',
      void 0,
      null,
      void 0,
    );

    expect(forgetCarriedStop).toHaveBeenCalledWith('t1');
    expect(order.slice(0, 2)).toEqual(['forget', 'store']);
  });

  it('is forgotten when a message is edited, even if the rest of the edit fails', async () => {
    const { service, forgetCarriedStop } = setup();

    await service.editAndRerunMessage('m1', 'u1', 'make a docx').catch(() => 'failed later');

    expect(forgetCarriedStop).toHaveBeenCalledWith('t1');
  });

  it('is forgotten when an answer is made again, even if the rest of it fails', async () => {
    const { service, forgetCarriedStop } = setup();

    await service.regenerateMessage('m1', 'u1').catch(() => 'failed later');

    expect(forgetCarriedStop).toHaveBeenCalledWith('t1');
  });

  it('is not forgotten for somebody else’s message', async () => {
    const { service, forgetCarriedStop } = setup();

    await expect(service.editAndRerunMessage('m1', 'u2', 'make a docx')).rejects.toThrow();

    expect(forgetCarriedStop).not.toHaveBeenCalled();
  });
});

// A second send stops the running answer on whichever replica holds it.
describe('a new run of a thread', () => {
  const send = (service: ReturnType<typeof setup>['service']): Promise<unknown> =>
    service.openTurn('u1', { threadId: 't1', content: 'x' }, 'AUTO', void 0, null, void 0);

  it('replaces the running one once the new message is stored', async () => {
    const { service, replaceRun, order } = setup();

    await send(service);

    expect(replaceRun).toHaveBeenCalledWith('t1');
    expect(order).toEqual(['forget', 'store', 'replace']);
  });

  it('replaces it before an edited or regenerated turn is published', async () => {
    const { service, order } = setup();

    await service.publishRerun({ id: 'm1', threadId: 't1' }, 'u1', 'x', undefined, undefined, null);

    expect(order).toEqual(['replace', 'publish']);
  });

  it('leaves the running answer alone when the send is refused', async () => {
    const { service, replaceRun } = setup();
    Object.assign(service, { storeUserMessage: vi.fn().mockRejectedValue(new Error('limit')) });

    await expect(send(service)).rejects.toThrow('limit');

    expect(replaceRun).not.toHaveBeenCalled();
  });
});
