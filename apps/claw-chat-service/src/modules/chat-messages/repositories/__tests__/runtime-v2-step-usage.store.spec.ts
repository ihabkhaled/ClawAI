import { RuntimeV2StepUsageStore } from '../runtime-v2-step-usage.store';

/** A Redis hash shared by every "replica": the two scripts the store uses, behaving as Redis does. */
function sharedRedis(): { evalFailFast: ReturnType<typeof vi.fn>; hash: Map<string, string> } {
  const hash = new Map<string, string>();
  const evalFailFast = vi.fn((script: string, _keys: string[], args: string[]) => {
    if (script.includes('read-steps')) return [...hash].flat();
    hash.set(args[0] as string, args[1] as string);
    return 'OK';
  });
  return { evalFailFast, hash };
}

const binding = { runId: 'run_aaaaaaaa', ttlSeconds: 900 } as never;

describe('RuntimeV2StepUsageStore', () => {
  it('adds up steps written by different replicas of the service', async () => {
    const redis = sharedRedis();
    const replicaA = new RuntimeV2StepUsageStore(redis as never);
    const replicaB = new RuntimeV2StepUsageStore(redis as never);

    await replicaA.record(binding, 'first:1', { inputTokens: 70_000, outputTokens: 100 });
    await replicaB.record(binding, 'res-1:1', { inputTokens: 80_000, outputTokens: 200 });
    await replicaA.record(binding, 'res-2:1', {
      inputTokens: 90_000,
      outputTokens: 300,
      cachedPromptTokens: 60_000,
    });

    expect(await replicaB.totals(binding)).toEqual({
      steps: 3,
      inputTokens: 240_000,
      outputTokens: 600,
      cachedInputTokens: 60_000,
    });
  });

  it('does not count a redelivered step twice', async () => {
    const redis = sharedRedis();
    const store = new RuntimeV2StepUsageStore(redis as never);

    await store.record(binding, 'res-1:1', { inputTokens: 1_000, outputTokens: 10 });
    await store.record(binding, 'res-1:1', { inputTokens: 1_000, outputTokens: 10 });

    expect(await store.totals(binding)).toMatchObject({ steps: 1, inputTokens: 1_000 });
  });

  it('keeps the run key alive with the run binding ttl, in milliseconds', async () => {
    const redis = sharedRedis();
    await new RuntimeV2StepUsageStore(redis as never).record(binding, 'first:1', {});
    expect(redis.evalFailFast.mock.calls[0]?.[2]).toEqual(['first:1', '[0,0,0]', '900000']);
    expect((redis.evalFailFast.mock.calls[0]?.[1] as string[])[0]).toContain('run_aaaaaaaa');
  });

  it('reads a hash that is not a flat field/value list as no totals', async () => {
    const store = new RuntimeV2StepUsageStore({ evalFailFast: vi.fn(() => 'oops') } as never);
    expect(await store.totals(binding)).toBeNull();
  });
});
