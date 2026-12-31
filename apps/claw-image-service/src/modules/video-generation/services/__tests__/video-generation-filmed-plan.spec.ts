import { vi } from 'vitest';
import type { UserEntitlements } from '@claw/shared-entitlements';

import { VideoGenerationStatus } from '../../../../generated/prisma';
import {
  contentSafetyStub,
  safetySettingsStub,
} from '../../../content-safety/__tests__/fixtures/content-safety.fixture';
import { ImagePlanGateManager } from '../../../image-generation/managers/image-plan-gate.manager';
import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';
import { VideoGenerationService } from '../video-generation.service';

// Filmed video is a paid-plan feature. The real plan gate is used; only auth-service's answer is made up.
const entitlements = (over: Record<string, unknown>): UserEntitlements =>
  ({
    userId: 'user-1',
    isAdmin: false,
    plan: { slug: 'free', featureGates: { allowImageGeneration: true } },
    ...over,
  }) as unknown as UserEntitlements;

const paid = { plan: { slug: 'starter', featureGates: { allowImageGeneration: true } } };

const dto = {
  prompt: 'A lighthouse at dusk',
  provider: 'VIDEO_GEMINI',
  model: 'veo-3.1-fast-generate-preview',
  userId: 'user-1',
  durationSeconds: 4,
  aspectRatio: '16:9' as const,
  isAutoMode: false,
};

function build(ent: UserEntitlements) {
  const failed = {
    id: 'gen-1',
    ...dto,
    status: VideoGenerationStatus.FAILED,
    supersededById: null,
    sourceFileId: null,
    originalPrompt: null,
  };
  const repo = {
    create: vi.fn().mockResolvedValue({ ...failed, status: VideoGenerationStatus.QUEUED }),
    findById: vi.fn().mockResolvedValue(failed),
    createSuccessor: vi.fn().mockResolvedValue({ ...failed, id: 'gen-2' }),
    markStarting: vi.fn().mockResolvedValue(false),
    fail: vi.fn().mockResolvedValue(true),
  };
  const execution = { execute: vi.fn() };
  const { registry, limits } = makeVideoLimits();
  const service = new VideoGenerationService(
    repo as never,
    execution as never,
    new ImagePlanGateManager(
      { getEntitlements: vi.fn().mockResolvedValue(ent) } as never,
      { getCostClass: vi.fn() } as never,
    ),
    { load: vi.fn() } as never,
    registry,
    limits,
    contentSafetyStub(),
    safetySettingsStub({}),
  );
  return { service, repo, execution };
}

const notOnPlan = { code: 'PLAN_FEATURE_DISABLED' };

describe('a filmed video needs a paid plan', () => {
  it.each([
    ['no bought credit', {}],
    ['bought credit while credit is charged', { hasPaygCredit: true }],
    ['no plan at all but bought credit', { plan: null, hasPaygCredit: true }],
  ])('refuses one clip without a paid plan: %s, before a row or a vendor', async (_name, over) => {
    const { service, repo, execution } = build(entitlements(over));

    await expect(service.enqueueGeneration(dto)).rejects.toMatchObject(notOnPlan);

    expect(repo.create).not.toHaveBeenCalled();
    expect(execution.execute).not.toHaveBeenCalled();
  });

  it('refuses a retry of an earlier clip on Free', async () => {
    const { service, repo, execution } = build(entitlements({}));

    await expect(service.retryGenerationForUser('gen-1', 'user-1')).rejects.toMatchObject(
      notOnPlan,
    );

    expect(repo.createSuccessor).not.toHaveBeenCalled();
    expect(execution.execute).not.toHaveBeenCalled();
  });

  it.each([
    ['a paid plan', paid],
    ['an administrator', { isAdmin: true }],
  ])('still films for %s', async (_name, over) => {
    const { service, repo } = build(entitlements(over));

    await service.enqueueGeneration(dto);

    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it('keeps refusing a paid plan without the media feature', async () => {
    const { service, repo } = build(entitlements({ plan: { slug: 'starter', featureGates: {} } }));

    await expect(service.enqueueGeneration(dto)).rejects.toMatchObject(notOnPlan);
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('leaves pictures on Free as they were', async () => {
    const gate = new ImagePlanGateManager(
      {
        getEntitlements: vi.fn().mockResolvedValue(entitlements({})),
      } as never,
      { getCostClass: vi.fn() } as never,
    );

    await expect(gate.assertCanGenerate('user-1')).resolves.toBeUndefined();
  });
});
