import { PaygMeter } from '../payg-meter';
import type { PaygHold } from '../payg-meter.types';

// The cached-audio count has to reach auth-service, or cached audio can never be
// priced apart and the fresh-audio count cannot be corrected.

const HOLD: PaygHold = {
  metered: true,
  maxOutputTokens: 100,
  clamped: false,
  reservationId: 'res-1',
  heldMicroUsd: 10,
  availableAfterMicroUsd: 90,
  reason: null,
};

describe('PaygMeter and cached audio', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  const finalizedUsage = async (cachedAudioPromptTokens?: number): Promise<object> => {
    const stub = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      json: async () => ({}),
      text: async () => '',
    });
    globalThis.fetch = stub as unknown as typeof fetch;
    const meter = new PaygMeter({ authServiceUrl: 'https://auth.test/', interServiceToken: 'tok' });
    await meter.finalize(HOLD, {
      promptTokens: 9_000,
      completionTokens: 40,
      cachedPromptTokens: 800,
      audioPromptTokens: 900,
      ...(cachedAudioPromptTokens === undefined ? {} : { cachedAudioPromptTokens }),
      reasoningTokens: 0,
    });
    const call = stub.mock.calls[0] as [string, { body: string }];
    return (JSON.parse(call[1].body) as { usage: object }).usage;
  };

  it('sends cachedAudioPromptTokens on finalize when positive', async () => {
    expect(await finalizedUsage(700.9)).toMatchObject({ cachedAudioPromptTokens: 700 });
  });

  it.each([undefined, 0, -3])('sends no cachedAudioPromptTokens for %s', async (value) => {
    expect(await finalizedUsage(value)).not.toHaveProperty('cachedAudioPromptTokens');
  });
});
