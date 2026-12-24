import { httpRequest } from '@claw/shared-utilities';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { resolveModelTokenBudget } from '../../utilities/model-token-budget.utility';
import { ModelCapabilityClient } from '../model-capability.client';
import { ModelContextWindowClient } from '../model-context-window.client';

vi.mock('@claw/shared-utilities', async (original) => ({
  ...(await original<object>()),
  httpRequest: vi.fn(),
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: (): Record<string, string> => ({
      ROUTING_SERVICE_URL: 'http://routing',
      CONNECTOR_SERVICE_URL: 'http://connector',
    }),
  },
}));
vi.mock('../../../../common/utilities', async (original) => ({
  ...(await original<object>()),
  buildInterServiceAuthHeader: (): string => 'Bearer test',
}));

const PROVIDER = 'OPENROUTER';
const MODEL = 'vendor/large-model';

type Answer = { ok: boolean; status: number; data: unknown };

function routingAnswer(contextWindowTokens: number | null, known: boolean): Answer {
  return {
    ok: true,
    status: 200,
    data: {
      provider: PROVIDER,
      modelKey: MODEL,
      contextWindowTokens,
      maxOutputTokens: null,
      known,
    },
  };
}

function connectorAnswer(contextWindowTokens?: number): Answer {
  return {
    ok: true,
    status: 200,
    data: { models: [{ provider: PROVIDER, modelKey: MODEL, contextWindowTokens }] },
  };
}

function answer(routing: Answer, connector: Answer | Error): void {
  vi.mocked(httpRequest).mockImplementation(async ({ url }: { url: string }) => {
    if (url.startsWith('http://routing')) return routing as never;
    if (connector instanceof Error) throw connector;
    return connector as never;
  });
}

describe('ModelContextWindowClient', () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
    ModelContextWindowClient.invalidateAll();
    ModelCapabilityClient.invalidate();
  });

  it('keeps the routing window and does not ask the connector catalog', async () => {
    answer(routingAnswer(200_000, true), connectorAnswer(1_048_576));
    await expect(
      new ModelContextWindowClient().findContextWindowTokens(PROVIDER, MODEL),
    ).resolves.toBe(200_000);
    expect(httpRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['routing has no row', routingAnswer(null, false)],
    ['the routing row has no window', routingAnswer(null, true)],
    ['routing is down', { ok: false, status: 503, data: null }],
  ])('uses the connector window when %s', async (_case, routing) => {
    answer(routing, connectorAnswer(1_048_576));
    await expect(
      new ModelContextWindowClient().findContextWindowTokens(PROVIDER, MODEL),
    ).resolves.toBe(1_048_576);
  });

  it('gives an agent on a gateway model the full history budget, not the 32k default', async () => {
    answer(routingAnswer(null, false), connectorAnswer(1_048_576));
    const contextWindowTokens = await new ModelContextWindowClient().findContextWindowTokens(
      PROVIDER,
      MODEL,
    );
    const budget = resolveModelTokenBudget({
      contextWindowTokens,
      provider: PROVIDER,
      requestedOutputTokens: null,
      systemOverheadTokens: 0,
      toolOverheadTokens: 0,
    });
    expect(budget.source).toBe('MODEL_CATALOG');
    expect(budget.availableInputTokens).toBe(96_000);
  });

  it.each([
    ['the connector does not know it either', connectorAnswer()],
    ['the connector is down', new Error('down')],
  ])('answers null, and never throws, when %s', async (_case, connector) => {
    answer(routingAnswer(null, false), connector);
    await expect(
      new ModelContextWindowClient().findContextWindowTokens(PROVIDER, MODEL),
    ).resolves.toBeNull();
  });
});
