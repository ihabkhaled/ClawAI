/**
 * A refused clip with the real service, the real content gate and the real execution manager: only the judge's
 * model, the money meter, the vendor and the database are faked, so "nothing started, nothing charged" is asserted
 * on the objects that would actually start and charge.
 */
import { vi } from 'vitest';

import {
  fakeJudge,
  NEUTRAL_ANSWER,
  safetySettingsStub,
} from '../../../content-safety/__tests__/fixtures/content-safety.fixture';
import { ContentSafetyMetricsService } from '../../../content-safety/services/content-safety-metrics.service';
import { ContentSafetyService } from '../../../content-safety/services/content-safety.service';
import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';
import { VideoExecutionManager } from '../../managers/video-execution.manager';
import { VideoGenerationService } from '../video-generation.service';

const vendor = vi.hoisted(() => ({ start: vi.fn(), poll: vi.fn(), download: vi.fn() }));
vi.mock('../../constants/video-provider-clients.constants', () => ({
  geminiVeoClient: vendor,
  xaiVideoClient: { start: vi.fn(), poll: vi.fn(), download: vi.fn() },
}));

const flush = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('a video the content check refuses, wired to the real execution manager', () => {
  it.each([
    ['CONTENT_NOT_ALLOWED', 422, fakeJudge({ ...NEUTRAL_ANSWER, minor: 1 })],
    ['CONTENT_CHECK_UNAVAILABLE', 503, fakeJudge({ answered: false, reason: 'TIMEOUT' })],
  ])('%s: no row, no hold, no settlement, no vendor job', async (code, status, judge) => {
    const repository = { create: vi.fn() };
    const payg = { reserve: vi.fn(), finalize: vi.fn(), release: vi.fn() };
    const { registry, limits, settings } = makeVideoLimits();
    const service = new VideoGenerationService(
      repository as never,
      new VideoExecutionManager(payg as never, registry, settings),
      { assertCanGenerate: vi.fn() } as never,
      { load: vi.fn() } as never,
      registry,
      limits,
      new ContentSafetyService(judge, safetySettingsStub(), new ContentSafetyMetricsService()),
      settings,
    );

    const error = await service
      .enqueueGeneration({
        prompt: 'placeholder request A',
        provider: 'VIDEO_GEMINI',
        model: 'veo-3.1-fast-generate-preview',
        userId: 'user-1',
        durationSeconds: 4,
        aspectRatio: '16:9',
        isAutoMode: true,
      })
      .catch((caught: unknown) => caught);
    await flush();

    expect(error).toMatchObject({ code });
    expect((error as { getStatus: () => number }).getStatus()).toBe(status);
    for (const spy of [
      repository.create,
      payg.reserve,
      payg.finalize,
      payg.release,
      vendor.start,
    ]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });
});
