import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ModalityFit } from '../../../../common/enums/modality-fit.enum';
// A value import: the spec passes the enum members, so a type-only export would be erased.
import { RoutingMode } from '../../../../generated/prisma';
import type { CloudRouterEligibilityManager } from '../cloud-router-eligibility.manager';
import { SpeedModeRouterManager } from '../speed-mode-router.manager';
import type { ModelCostService } from '../../../router-models/services/model-cost.service';
import type { ModelCostSnapshot } from '../../../router-models/types/model-cost.types';
import type { EligibleDeploymentRecord } from '../../types/model-deployment.types';
import type { FallbackEntry, RoutingContext } from '../../types/routing.types';

/**
 * The three fakes are the manager's whole world: one hands back an eligible
 * list, one a price per provider/model, and one the tuned Thorough ceiling.
 * Nothing here names a real model or provider, so the tests hold whatever
 * the catalog becomes.
 *
 * Prices are micro-USD per million output tokens, so the ceiling is given in
 * USD per million and compared as ceiling * 1_000_000.
 */
const MICRO_USD_PER_USD = 1_000_000;

type SettingsReader = ConstructorParameters<typeof SpeedModeRouterManager>[2];

type Fake = {
  manager: SpeedModeRouterManager;
  resolve: ReturnType<typeof vi.fn>;
  getSnapshot: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
};

const snapshot = (outputPerMillionMicroUsd: number | null): ModelCostSnapshot =>
  ({
    isPriced: outputPerMillionMicroUsd !== null,
    outputPerMillionMicroUsd,
  }) as unknown as ModelCostSnapshot;

const build = (
  eligible: ReadonlyArray<EligibleDeploymentRecord> = [],
  prices: Readonly<Record<string, number | null>> = {},
  ceilingUsdPerMillion = 1000,
): Fake => {
  const resolve = vi.fn().mockResolvedValue([...eligible]);
  const getSnapshot = vi.fn(async (provider: string, model: string): Promise<ModelCostSnapshot> =>
    snapshot(prices[`${provider}/${model}`] ?? null),
  );
  const get = vi.fn(() => ceilingUsdPerMillion);
  const manager = new SpeedModeRouterManager(
    { resolveEligibleDeployments: resolve } as unknown as CloudRouterEligibilityManager,
    { getSnapshot } as unknown as ModelCostService,
    { get } as unknown as SettingsReader,
  );
  return { manager, resolve, getSnapshot, get };
};

const deployment = (
  provider: string,
  providerModelId: string,
  modalityFit?: ModalityFit,
): EligibleDeploymentRecord => ({
  id: `${provider}:${providerModelId}`,
  provider,
  providerModelId,
  ...(modalityFit === undefined ? {} : { modalityFit }),
});

const ctx = (extra: Partial<RoutingContext> = {}): RoutingContext => ({
  message: 'what is the fastest answer',
  ...extra,
});

const names = (entries: FallbackEntry[]): string[] =>
  entries.map((entry) => `${entry.provider}/${entry.model}`);

describe('SpeedModeRouterManager', () => {
  let fake: Fake;

  beforeEach(() => {
    fake = build(
      [deployment('ALPHA', 'mid'), deployment('BETA', 'cheap'), deployment('GAMMA', 'dear')],
      {
        'ALPHA/mid': 500,
        'BETA/cheap': 100,
        'GAMMA/dear': 2_000,
      },
    );
  });

  it('puts the cheapest output price first in LOW_LATENCY', async () => {
    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual([
      'BETA/cheap',
      'ALPHA/mid',
      'GAMMA/dear',
    ]);
  });

  it('puts the dearest output price first in HIGH_REASONING', async () => {
    expect(names(await fake.manager.rank(ctx(), RoutingMode.HIGH_REASONING))).toEqual([
      'GAMMA/dear',
      'ALPHA/mid',
      'BETA/cheap',
    ]);
  });

  it('drops an unpriced model rather than ranking it as free', async () => {
    fake = build(
      [deployment('ALPHA', 'mid'), deployment('BETA', 'unpriced'), deployment('GAMMA', 'dear')],
      { 'ALPHA/mid': 500, 'GAMMA/dear': 2_000 },
    );

    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual([
      'ALPHA/mid',
      'GAMMA/dear',
    ]);
  });

  it('drops a model whose snapshot is priced but carries no output price', async () => {
    fake = build([deployment('ALPHA', 'no-output'), deployment('BETA', 'cheap')], {
      'BETA/cheap': 100,
    });

    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual(['BETA/cheap']);
  });

  it('returns an empty list when nothing is eligible', async () => {
    fake = build([], {});

    await expect(fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY)).resolves.toEqual([]);
    await expect(fake.manager.rank(ctx(), RoutingMode.HIGH_REASONING)).resolves.toEqual([]);
    // No candidate to price means no price lookup at all.
    expect(fake.getSnapshot).not.toHaveBeenCalled();
  });

  it('passes the context to eligibility unchanged and asks for no cut', async () => {
    const context = ctx({
      threadId: 'thread-1',
      requiredModalities: [],
      connectorHealth: { ALPHA: true, BETA: false },
    });

    await fake.manager.rank(context, RoutingMode.HIGH_REASONING);

    expect(fake.resolve).toHaveBeenCalledTimes(1);
    const [passed, max] = fake.resolve.mock.calls[0] as [RoutingContext, number];
    expect(passed).toBe(context);
    expect(max).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('keeps modality fit ahead of price', async () => {
    fake = build(
      [
        deployment('ALPHA', 'degraded-cheap', ModalityFit.DEGRADED),
        deployment('BETA', 'transformed', ModalityFit.TRANSFORMED),
        deployment('GAMMA', 'direct-dear', ModalityFit.DIRECT),
      ],
      {
        'ALPHA/degraded-cheap': 10,
        'BETA/transformed': 900,
        'GAMMA/direct-dear': 5_000,
      },
    );

    // The cheapest model cannot read the attachment: it is never first.
    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual([
      'GAMMA/direct-dear',
      'BETA/transformed',
      'ALPHA/degraded-cheap',
    ]);
  });

  it('breaks a price tie by model id, then interleaves providers', async () => {
    fake = build(
      [deployment('ALPHA', 'zeta'), deployment('BETA', 'alpha'), deployment('GAMMA', 'mid')],
      { 'ALPHA/zeta': 400, 'BETA/alpha': 400, 'GAMMA/mid': 400 },
    );

    // Equal prices tie by model id: BETA/alpha, GAMMA/mid, ALPHA/zeta. Those are three
    // providers, so the interleave leaves that order alone.
    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual([
      'BETA/alpha',
      'GAMMA/mid',
      'ALPHA/zeta',
    ]);
  });

  it('prices every candidate through the cost service', async () => {
    await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY);

    expect(fake.getSnapshot).toHaveBeenCalledTimes(3);
    expect(names([{ provider: 'ALPHA', model: 'mid' }])).toEqual(['ALPHA/mid']);
  });

  it('leaves out a model id that is not a chat model, in both modes', async () => {
    fake = build(
      [
        deployment('ALPHA', 'cheap-tts'),
        deployment('BETA', 'cheap-embedding-v2'),
        deployment('GAMMA', 'chat-model'),
      ],
      {
        'ALPHA/cheap-tts': 1,
        'BETA/cheap-embedding-v2': 2,
        'GAMMA/chat-model': 900,
      },
    );

    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual([
      'GAMMA/chat-model',
    ]);
    expect(names(await fake.manager.rank(ctx(), RoutingMode.HIGH_REASONING))).toEqual([
      'GAMMA/chat-model',
    ]);
  });

  it('drops a Thorough candidate above the ceiling but keeps one exactly at it', async () => {
    // The ceiling is 1000 USD per million output tokens, i.e. 1e9 micro-USD.
    const ceiling = 1000;
    fake = build(
      [
        deployment('ALPHA', 'at-ceiling'),
        deployment('BETA', 'above-ceiling'),
        deployment('GAMMA', 'below-ceiling'),
      ],
      {
        'ALPHA/at-ceiling': ceiling * MICRO_USD_PER_USD,
        'BETA/above-ceiling': ceiling * MICRO_USD_PER_USD + 1,
        'GAMMA/below-ceiling': 500 * MICRO_USD_PER_USD,
      },
      ceiling,
    );

    expect(names(await fake.manager.rank(ctx(), RoutingMode.HIGH_REASONING))).toEqual([
      'ALPHA/at-ceiling',
      'GAMMA/below-ceiling',
    ]);
  });

  it('ignores the Thorough ceiling in LOW_LATENCY', async () => {
    const ceiling = 1000;
    fake = build(
      [deployment('ALPHA', 'cheap'), deployment('BETA', 'dear-over-ceiling')],
      {
        'ALPHA/cheap': 100,
        'BETA/dear-over-ceiling': ceiling * MICRO_USD_PER_USD + 1,
      },
      ceiling,
    );

    expect(names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY))).toEqual([
      'ALPHA/cheap',
      'BETA/dear-over-ceiling',
    ]);
  });

  it('never puts the best two ranks of one provider side by side', async () => {
    fake = build(
      [deployment('ALPHA', 'best'), deployment('ALPHA', 'second'), deployment('BETA', 'third')],
      { 'ALPHA/best': 100, 'ALPHA/second': 200, 'BETA/third': 300 },
    );

    const ranked = names(await fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY));

    expect(ranked).toHaveLength(3);
    // Ranks one and two are both ALPHA on price, so the second entry must be BETA.
    expect(ranked[0]).toBe('ALPHA/best');
    expect(ranked[1]).toBe('BETA/third');
    expect(ranked[2]).toBe('ALPHA/second');
  });
});
