import { type Mock, vi } from 'vitest';

import type { UnbilledThinkingCall } from '../../types/unbilled-thinking.types';
import { UnbilledThinkingClient } from '../unbilled-thinking.client';

vi.mock('@claw/shared-utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn(),
}));
vi.mock('../../../../common/utilities', () => ({
  buildInterServiceAuthHeader: vi.fn(() => 'Service test-token'),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: () => ({ AUTH_SERVICE_URL: 'http://auth', ROUTING_SERVICE_URL: 'http://routing' }),
  },
}));

const { httpRequest } = (await vi.importMock('@claw/shared-utilities')) as { httpRequest: Mock };

const CALL: UnbilledThinkingCall = {
  userId: 'user-1',
  provider: 'GEMINI',
  model: 'models/gemini-3-flash-preview',
  thinkingTokens: 3932,
  promptTokens: 3000,
  context: 'CHAT',
  answered: true,
};

const CARD = {
  outputPerMillionMicroUsd: 3_000_000,
  reasoningPerMillionMicroUsd: null,
  longContextThresholdTokens: null,
  longContextOutputPerMillionMicroUsd: null,
  isPriced: true,
  isFallbackRate: false,
};

function answers(card: unknown, authStatus = 204): void {
  httpRequest.mockImplementation(async (options: { url: string }) =>
    options.url.startsWith('http://routing')
      ? { ok: true, status: 200, data: card }
      : { ok: authStatus < 300, status: authStatus, data: null },
  );
}

const recorded = (): Record<string, unknown> =>
  httpRequest.mock.calls
    .map((call) => call[0] as { url: string; body?: Record<string, unknown> })
    .find((options) => options.url.startsWith('http://auth'))?.body ?? {};

describe('UnbilledThinkingClient (ADR-267)', () => {
  const client = new UnbilledThinkingClient();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends auth the tokens with their cost at the published output price', async () => {
    answers(CARD);

    await client.record(CALL);

    // 3932 tokens at $3.00 a million.
    expect(recorded()).toEqual({
      userId: 'user-1',
      provider: 'GEMINI',
      model: 'models/gemini-3-flash-preview',
      thinkingTokens: 3932,
      estimatedCostMicroUsd: 11_796,
      context: 'CHAT',
      answered: true,
    });
    const auth = httpRequest.mock.calls.find((call) => call[0].url.startsWith('http://auth'))?.[0];
    expect(auth.url).toBe('http://auth/api/v1/internal/quota/unbilled-thinking');
    expect(auth.headers).toEqual({ Authorization: 'Service test-token' });
  });

  it.each([
    ['the reasoning rate when one is published', { reasoningPerMillionMicroUsd: 1_000_000 }, 3932],
    [
      'the long-prompt output rate over the threshold',
      { longContextThresholdTokens: 2000, longContextOutputPerMillionMicroUsd: 6_000_000 },
      23_592,
    ],
    ['nothing for an unpriced model', { isPriced: false }, null],
    ['nothing for a stand-in rate', { isFallbackRate: true }, null],
    ['nothing without an output price', { outputPerMillionMicroUsd: null }, null],
  ])('prices it with %s', async (_label, change, cost) => {
    answers({ ...CARD, ...change });

    await client.record(CALL);

    expect(recorded()['estimatedCostMicroUsd']).toBe(cost);
  });

  it('adds the price of a prompt the platform paid, and says unknown without an input price', async () => {
    const call = { ...CALL, promptTokens: 10_000, promptPaidByPlatform: true as const };
    answers({ ...CARD, longContextThresholdTokens: null, inputPerMillionMicroUsd: 500_000 });
    await client.record(call);
    expect(recorded()['estimatedCostMicroUsd']).toBe(11_796 + 5_000);

    vi.clearAllMocks();
    answers({ ...CARD, longContextThresholdTokens: null, inputPerMillionMicroUsd: null });
    await client.record(call);
    expect(recorded()['estimatedCostMicroUsd']).toBeNull();
  });

  it('records the tokens with an unknown cost when routing is down', async () => {
    httpRequest.mockImplementation(async (options: { url: string }) => {
      if (options.url.startsWith('http://routing')) {
        throw new Error('down');
      }
      return { ok: true, status: 204, data: null };
    });

    await client.record(CALL);

    expect(recorded()).toMatchObject({ thinkingTokens: 3932, estimatedCostMicroUsd: null });
  });

  it.each([404, 503])('never throws when auth answers %i', async (status) => {
    answers(CARD, status);

    await expect(client.record(CALL)).resolves.toBeUndefined();
  });

  it('never throws when auth is unreachable', async () => {
    httpRequest.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(client.record(CALL)).resolves.toBeUndefined();
  });
});
