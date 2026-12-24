import {
  VideoProjectKind,
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotKind,
  VideoShotStatus,
} from '../../../../generated/prisma';
import { VIDEO_PROJECT_EXPORT_VERSION } from '../../constants/video-project.constants';
import type { VideoExportProjectInput } from '../../types/video-project.types';
import { buildVideoProjectExport } from '../video-project-export.utility';
import { progressPercent } from '../video-project-progress.utility';
import { NOW, shot } from './video-project.fixtures';

const running = (step: VideoProjectStep) => ({ status: VideoProjectStatus.RUNNING, step });

describe('progressPercent', () => {
  it('is 0 for a draft, 100 for a finished video and never 100 while running', () => {
    expect(
      progressPercent({ status: VideoProjectStatus.DRAFT, step: VideoProjectStep.STORYBOARD }, []),
    ).toBe(0);
    expect(
      progressPercent({ status: VideoProjectStatus.COMPLETED, step: VideoProjectStep.DELIVER }, []),
    ).toBe(100);
    expect(progressPercent(running(VideoProjectStep.DELIVER), [])).toBe(85);
  });

  it('grows with the shots done inside the current step', () => {
    const none = progressPercent(running(VideoProjectStep.SHOTS), [
      shot({ id: 'a' }),
      shot({ id: 'b' }),
    ]);
    const half = progressPercent(running(VideoProjectStep.SHOTS), [
      shot({ id: 'a', status: VideoShotStatus.SETTLED }),
      shot({ id: 'b' }),
    ]);
    expect(half).toBeGreaterThan(none);
  });
});

describe('buildVideoProjectExport', () => {
  const exportedShot = (sceneId: string, position: number) => ({
    sceneId,
    position,
    kind: VideoShotKind.FILMED,
    status: VideoShotStatus.SETTLED,
    seconds: 5,
    height: 720,
    prompt: sceneId,
    chargedMicroUsd: 400_000,
    outputFileId: `f-${sceneId}`,
    createdAt: NOW,
  });
  const input: VideoExportProjectInput = {
    id: 'p1',
    status: VideoProjectStatus.COMPLETED,
    step: VideoProjectStep.DELIVER,
    kind: VideoProjectKind.FILMED,
    spec: { version: 1 },
    shape: '16:9',
    height: 720,
    fps: 30,
    targetSeconds: 15,
    language: 'ar',
    quotedMicroUsd: 900_000,
    chargedMicroUsd: 800_000,
    refundedMicroUsd: 0,
    outputFileId: 'f-out',
    outputMs: 15_000,
    createdAt: NOW,
    completedAt: NOW,
    shots: [exportedShot('s2', 2), exportedShot('s1', 1)],
  };

  it('lists the user data in shot order with ISO dates', () => {
    const result = buildVideoProjectExport([input], NOW);
    expect(result.version).toBe(VIDEO_PROJECT_EXPORT_VERSION);
    expect(result.exportedAt).toBe(NOW.toISOString());
    expect(result.projects[0]?.shots.map((s) => s.sceneId)).toEqual(['s1', 's2']);
    expect(result.projects[0]?.createdAt).toBe(NOW.toISOString());
  });

  it('never carries lease, hold, vendor or internal fields even when the row has them', () => {
    const row = {
      ...input,
      leaseOwner: 'worker-secret',
      idempotencyKey: 'key-secret',
      platformCostMicroUsd: 5,
      shots: input.shots.map((s) => ({
        ...s,
        holdReservationId: 'hold-secret',
        providerOperationId: 'op-secret',
        vendorCostMicroUsd: 777,
        userId: 'user-secret',
      })),
    };
    const text = JSON.stringify(buildVideoProjectExport([row], NOW));
    for (const secret of [
      'worker-secret',
      'key-secret',
      'hold-secret',
      'op-secret',
      'platformCost',
      'vendorCost',
      'user-secret',
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
