import { beforeEach, describe, expect, it, vi } from 'vitest';

import { chatRepository } from '@/repositories/chat/chat.repository';

// Review K, M3 (client half): this client can draw the connect and approval cards, so every send
// that can pause for one says so. A client that does not say so is answered at once with a notice.
const postMock = vi.hoisted(() => vi.fn());

vi.mock('@/services/shared/api-client', () => ({
  apiClient: { post: postMock, get: vi.fn() },
}));

const BODY = { threadId: 't1', content: 'hello' };

describe('chat repository sends platformCards on every surface that can pause', () => {
  beforeEach(() => {
    postMock.mockReset().mockResolvedValue({ data: {} });
  });

  const surfaces: ReadonlyArray<readonly [string, string, () => Promise<unknown>]> = [
    ['normal chat', '/chat-messages', () => chatRepository.createMessage({ ...BODY } as never)],
    ['compare', '/chat-messages/parallel', () => chatRepository.sendParallel({ ...BODY } as never)],
    [
      'consensus',
      '/chat-messages/consensus',
      () => chatRepository.sendConsensus({ ...BODY } as never),
    ],
    [
      'escalation',
      '/chat-messages/escalation-chain',
      () => chatRepository.sendEscalationChain({ ...BODY } as never),
    ],
    [
      'decompose',
      '/chat-messages/decompose',
      () => chatRepository.decomposeTask({ ...BODY } as never),
    ],
    [
      'best of n',
      '/chat-messages/best-of-n',
      () => chatRepository.bestOfNMessage({ ...BODY } as never),
    ],
    [
      'pipeline',
      '/chat-messages/pipeline',
      () => chatRepository.sendPipeline({ ...BODY } as never),
    ],
    [
      'cost ensemble',
      '/chat-messages/cost-ensemble',
      () => chatRepository.sendCostEnsemble({ ...BODY } as never),
    ],
    [
      'role pack',
      '/chat-messages/role-pack',
      () => chatRepository.sendRolePack({ ...BODY } as never),
    ],
  ];

  it.each(surfaces)('%s', async (_name, path, send) => {
    await send();
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(postMock.mock.calls[0]?.[0]).toBe(path);
    expect(postMock.mock.calls[0]?.[1]).toEqual({ ...BODY, platformCards: true });
  });

  it('never changes the caller object', async () => {
    const body = { ...BODY };
    await chatRepository.sendConsensus(body as never);
    expect(body).toEqual(BODY);
  });

  it('adds nothing to the surfaces that never use platform tools (repair, verify)', async () => {
    await chatRepository.repairMessage({ ...BODY } as never);
    await chatRepository.sendVerify({ ...BODY } as never);
    expect(postMock.mock.calls[0]?.[1]).toEqual(BODY);
    expect(postMock.mock.calls[1]?.[1]).toEqual(BODY);
  });
});
