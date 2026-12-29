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
 * The two fakes are the manager's whole world: one hands back an eligible
 * list, the other a price per provider/model. Nothing here names a real model
 * or provider, so the tests hold whatever the catalog becomes.
 */
type Fake = {
  manager: SpeedModeRouterManager;
  resolve: ReturnType<typeof vi.fn>;
  getSnapshot: ReturnType<typeof vi.fn>;
};

const snapshot = (outputPerMillionMicroUsd: number | null): ModelCostSnapshot =>
  ({
    isPriced: outputPerMillionMicroUsd !== null,
    outputPerMillionMicroUsd,
  }) as unknown as ModelCostSnapshot;

const build = (
  eligible: ReadonlyArray<EligibleDeploymentRecord> = [],
  prices: Readonly<Record<string, number | null>> = {},
): Fake => {
  const resolve = vi.fn().mockResolvedValue([...eligible]);
  const getSnapshot = vi.fn(async (provider: string, model: string): Promise<ModelCostSnapshot> =>
    snapshot(prices[`${provider}/${model}`] ?? null),
  );
  const manager = new SpeedModeRouterManager(
    { resolveEligibleDeployments: resolve } as unknown as CloudRouterEligibilityManager,
    { getSnapshot } as unknown as ModelCostService,
  );
  return { manager, resolve, getSnapshot };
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
    await expect(fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY)).resolves.toEqual([
      { provider: 'BETA', model: 'cheap' },
      { provider: 'ALPHA', model: 'mid' },
      { provider: 'GAMMA', model: 'dear' },
    ]);
  });

  it('puts the dearest output price first in HIGH_REASONING', async () => {
    await expect(fake.manager.rank(ctx(), RoutingMode.HIGH_REASONING)).resolves.toEqual([
      { provider: 'GAMMA', model: 'dear' },
      { provider: 'ALPHA', model: 'mid' },
      { provider: 'BETA', model: 'cheap' },
    ]);
  });

  it('drops an unpriced model rather than ranking it as free', async () => {
    fake = build(
      [deployment('ALPHA', 'mid'), deployment('BETA', 'unpriced'), deployment('GAMMA', 'dear')],
      { 'ALPHA/mid': 500, 'GAMMA/dear': 2_000 },
    );

    await expect(fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY)).resolves.toEqual([
      { provider: 'ALPHA', model: 'mid' },
      { provider: 'GAMMA', model: 'dear' },
    ]);
  });

  it('drops a model whose snapshot is priced but carries no output price', async () => {
    fake = build([deployment('ALPHA', 'no-output'), deployment('BETA', 'cheap')], {
      'BETA/cheap': 100,
    });

    await expect(fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY)).resolves.toEqual([
      { provider: 'BETA', model: 'cheap' },
    ]);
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
    await expect(fake.manager.rank(ctx(), RoutingMode.LOW_LATENCY)).resolves.toEqual([
      { provider: 'GAMMA', model: 'direct-dear' },
      { provider: 'BETA', model: 'transformed' },
      { provider: 'ALPHA', model: 'degraded-cheap' },
    ]);
  });

  it('breaks a price tie by model id', async () => {
    fake = build(
      [deployment('ALPHA', 'zeta'), deployment('BETA', 'alpha'), deployment('GAMMA', 'mid')],
      { 'ALPHA/zeta': 400, 'BETA/alpha': 400, 'GAMMA/mid': 400 },
    );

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
});
