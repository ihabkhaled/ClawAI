import {
  VideoProjectStatus,
  VideoProjectStep,
  VideoShotKind,
  VideoShotStatus,
} from '../../../../generated/prisma';
import type { VideoProjectState, VideoShotState } from '../../types/video-project.types';

export const NOW = new Date('2026-12-24T12:00:00.000Z');

export function minutesFromNow(minutes: number): Date {
  return new Date(NOW.getTime() + minutes * 60_000);
}

export function project(overrides: Partial<VideoProjectState> = {}): VideoProjectState {
  return {
    id: 'p1',
    status: VideoProjectStatus.RUNNING,
    step: VideoProjectStep.SHOTS,
    leaseOwner: null,
    leaseExpiresAt: null,
    stopRequestedAt: null,
    shotsKeepUntil: null,
    assembleAttempts: 0,
    quotedMicroUsd: 1_000_000,
    chargedMicroUsd: 0,
    ...overrides,
  };
}

export function shot(overrides: Partial<VideoShotState> = {}): VideoShotState {
  return {
    id: 's1',
    sceneId: 'scene-1',
    kind: VideoShotKind.FILMED,
    status: VideoShotStatus.PENDING,
    holdReservationId: null,
    holdExpiresAt: null,
    providerOperationId: null,
    vendorCalledAt: null,
    remakes: 0,
    quotedMicroUsd: 200_000,
    chargedMicroUsd: 0,
    vendorCostMicroUsd: 0,
    keepUntil: null,
    ...overrides,
  };
}
