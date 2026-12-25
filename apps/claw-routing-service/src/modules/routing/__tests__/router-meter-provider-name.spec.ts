import { type Mock, vi } from 'vitest';
import { PaygMeter } from '@claw/shared-entitlements';
import { RouterProvider } from '../../../generated/prisma';
import { RouterInferenceCoordinatorManager } from '../managers/router-inference-coordinator.manager';
import type {
  RouterChainEntryInput,
  RouterCoordinatorOptions,
  RouterInferenceProvider,
} from '../types/router-inference.types';

/**
 * Auth cannot tell the local Ollama runtime from the Ollama cloud connector when both arrive as `OLLAMA`, so the
 * meter is told `LOCAL` for the local one. Only that name changes: the call, the attempt record and the trace keep
 * the router's own provider.
 */
const ANSWER = JSON.stringify({
  deploymentId: 'dep_a',
  workflow: 'DIRECT',
  confidence: 0.9,
  reasonCodes: ['MATCH'],
});

const adapter = (provider: RouterProvider): { adapter: RouterInferenceProvider; invoke: Mock } => {
  const invoke = vi.fn().mockResolvedValue({
    ok: true,
    raw: ANSWER,
    latencyMs: 10,
    inputTokens: 4,
    outputTokens: 2,
  });
  return { invoke, adapter: { provider, invoke } };
};

const options = (provider: RouterProvider): RouterCoordinatorOptions => {
  const entry: RouterChainEntryInput = {
    entryId: 'e1',
    order: 1,
    provider,
    providerModelId: 'gemma3:4b',
    deploymentId: 'dep_a',
    attemptTimeoutMs: 1_600,
    retries: 0,
    triggers: [],
  };
  return {
    traceId: 'trace-1',
    userId: 'usr_1',
    prompt: 'route this',
    chain: [entry],
    totalDeadlineMs: 5_000,
    maxAttempts: 2,
    minConfidence: 0.75,
    eligibleDeploymentIds: ['dep_a'],
  };
};

describe('the provider name the router gives the meter', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it.each([
    [RouterProvider.OLLAMA, 'LOCAL'],
    [RouterProvider.OLLAMA_CLOUD, 'OLLAMA_CLOUD'],
    [RouterProvider.LLAMACPP, 'LLAMACPP'],
  ])('a %s entry is metered as %s and otherwise unchanged', async (provider, metered) => {
    const reserve = vi.fn().mockResolvedValue({ metered: false, maxOutputTokens: 100 });
    const payg = { reserve, finalize: vi.fn(), release: vi.fn() };
    const local = adapter(provider);

    const result = await new RouterInferenceCoordinatorManager(payg as unknown as PaygMeter).run(
      new Map([[provider, local.adapter]]),
      options(provider),
    );

    expect(reserve.mock.calls[0]?.[0]).toMatchObject({ provider: metered });
    expect(local.invoke).toHaveBeenCalledTimes(1);
    expect(result.attempts[0]?.provider).toBe(provider);
  });

  // Today's exempt list (OLLAMA included) and the one of the pending meter change.
  it.each([
    ['today', undefined],
    ['after the meter change', ['LLAMACPP', 'LOCAL']],
  ])('runs a local entry while auth is unreachable (%s)', async (_label, exemptProviders) => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) as never;
    const payg = new PaygMeter({
      authServiceUrl: 'https://auth.test',
      interServiceToken: 'tok',
      ...(exemptProviders === undefined ? {} : { exemptProviders }),
    });
    const local = adapter(RouterProvider.OLLAMA);

    const result = await new RouterInferenceCoordinatorManager(payg).run(
      new Map([[RouterProvider.OLLAMA, local.adapter]]),
      options(RouterProvider.OLLAMA),
    );

    expect(result.ok).toBe(true);
    expect(local.invoke).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
