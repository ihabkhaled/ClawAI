import { vi } from 'vitest';

import { makeVideoLimits } from '../../__tests__/video-settings.fixtures';
import type { VideoShotHooks, VideoShotRequest } from '../../types/video-shot.types';
import { VideoShotService } from '../video-shot.service';

const SETTLEMENT = { hold: {}, usage: {}, calls: { videoSeconds: 6 } };

const request: VideoShotRequest = {
  shotId: 'shot-1',
  userId: 'user-1',
  provider: 'VIDEO_GROK',
  model: 'grok-imagine-video-1.5-lite',
  prompt: 'A lighthouse at dusk',
  durationSeconds: 6,
  aspectRatio: '9:16',
  heightPixels: 720,
};

describe('VideoShotService', () => {
  let execution: Record<string, ReturnType<typeof vi.fn>>;
  let sourceImages: { load: ReturnType<typeof vi.fn> };
  let service: VideoShotService;
  const hooks: VideoShotHooks = {
    isCancelled: () => Promise.resolve(false),
    onHold: vi.fn(),
    onOperation: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    execution = {
      execute: vi.fn().mockResolvedValue({
        fileId: 'file-1',
        sizeBytes: 10,
        mimeType: 'video/mp4',
        durationSeconds: 6,
        priceKey: 'grok-imagine-video-1.5-lite@720p',
        latencyMs: 5,
        settlement: SETTLEMENT,
      }),
      settle: vi.fn().mockResolvedValue(undefined),
      releaseUnpersisted: vi.fn().mockResolvedValue(undefined),
      releaseAbandoned: vi.fn().mockResolvedValue(undefined),
      settleAbandoned: vi.fn().mockResolvedValue(undefined),
    };
    sourceImages = { load: vi.fn().mockResolvedValue({ base64: 'QUJD', mimeType: 'image/png' }) };
    const { registry, limits } = makeVideoLimits();
    service = new VideoShotService(execution as never, limits, registry, sourceImages as never);
  });

  it('runs one clip with the shot id as the hold key and returns the open settlement', async () => {
    const result = await service.runShot(request, hooks);

    expect(execution['execute']).toHaveBeenCalledWith(
      expect.objectContaining({
        generationId: 'shot-1',
        requestId: 'video-shot:shot-1',
        heightPixels: 720,
        durationSeconds: 6,
        onHoldReserved: hooks.onHold,
        onOperation: hooks.onOperation,
      }),
    );
    expect(result).toMatchObject({
      fileId: 'file-1',
      priceKey: 'grok-imagine-video-1.5-lite@720p',
    });
    expect(result.settlement).toBe(SETTLEMENT);
    expect(execution['settle']).not.toHaveBeenCalled();
  });

  it('refuses in words, before any hold or picture read, a clip longer than the model makes', async () => {
    await expect(service.runShot({ ...request, durationSeconds: 40 }, hooks)).rejects.toMatchObject(
      {
        code: 'VIDEO_LENGTH_NOT_SUPPORTED',
      },
    );
    expect(execution['execute']).not.toHaveBeenCalled();
    expect(sourceImages.load).not.toHaveBeenCalled();
  });

  it('loads the start picture and the references for the owner before the hold', async () => {
    await service.runShot({ ...request, sourceFileId: 'a', referenceFileIds: ['b', 'c'] }, hooks);

    expect(sourceImages.load.mock.calls).toEqual([
      ['a', 'user-1'],
      ['b', 'user-1'],
      ['c', 'user-1'],
    ]);
    const input = execution['execute']!.mock.calls[0]?.[0] as { referenceImages: unknown[] };
    expect(input.referenceImages).toHaveLength(2);
  });

  it('on a restart passes the saved vendor job id and reads no picture, so nothing is bought twice', async () => {
    await service.runShot({ ...request, sourceFileId: 'a', resumeOperationId: 'job-9' }, hooks);

    expect(sourceImages.load).not.toHaveBeenCalled();
    expect(execution['execute']).toHaveBeenCalledWith(
      expect.objectContaining({ resumeOperationId: 'job-9' }),
    );
  });

  it('refuses OpenRouter while its switch is off', async () => {
    await expect(
      service.runShot({ ...request, provider: 'VIDEO_OPENROUTER', model: 'vendor/model' }, hooks),
    ).rejects.toMatchObject({ code: 'VIDEO_PROVIDER_DISABLED' });
  });

  it('finalizes a clip the runner cannot keep: the vendor made it, so the money is owed', async () => {
    await service.releaseShot(SETTLEMENT as never);

    expect(execution['settle']).toHaveBeenCalledWith(SETTLEMENT);
    expect(execution['releaseUnpersisted']).not.toHaveBeenCalled();
  });

  it('finalizes by id on the asked seconds once the vendor has the job, releases by id before it', async () => {
    await service.finalizeHoldById('res-2', 6);
    await service.releaseHoldById('res-1');

    expect(execution['settleAbandoned']).toHaveBeenCalledWith('res-2', 6);
    expect(execution['releaseAbandoned']).toHaveBeenCalledWith('res-1', 'shot');
    expect(execution['settle']).not.toHaveBeenCalled();
  });

  it('settles on the measured seconds through the execution manager', async () => {
    await service.settleShot(SETTLEMENT as never);

    expect(execution['settle']).toHaveBeenCalledWith(SETTLEMENT);
  });

  it('hands the age of the hold to a restarted shot', async () => {
    await service.runShot({ ...request, resumeOperationId: 'job-9', heldSince: 123_456 }, hooks);

    expect(execution['execute']).toHaveBeenCalledWith(
      expect.objectContaining({ resumeOperationId: 'job-9', heldSince: 123_456 }),
    );
  });

  it('describes a model at a size with the row it is metered on', () => {
    expect(service.describeModel('VIDEO_GEMINI', 'gemini-omni-1.2-flash', 720)).toMatchObject({
      minSeconds: 3,
      maxSeconds: 15,
      priceKey: 'gemini-omni-1.2-flash@720p',
    });
  });
});
