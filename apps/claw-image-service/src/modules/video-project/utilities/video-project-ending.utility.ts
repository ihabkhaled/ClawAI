import { VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import { VIDEO_SHOT_KEPT_STATUSES } from '../constants/video-project.constants';
import { ProjectEndingOutcome } from '../enums/video-project.enums';
import type {
  ProjectEnding,
  ProjectEndingInput,
  VideoShotState,
} from '../types/video-project.types';
import { sumMicroUsd } from './video-project-money.utility';

function isKeptAndFresh(shot: VideoShotState, now: Date): boolean {
  return (
    VIDEO_SHOT_KEPT_STATUSES.includes(shot.status) &&
    (shot.keepUntil === null || shot.keepUntil.getTime() > now.getTime())
  );
}

export function canAssembleFromKept(shots: readonly VideoShotState[], now: Date): boolean {
  return shots
    .filter((shot) => shot.kind !== VideoShotKind.DRAWN && shot.status !== VideoShotStatus.SKIPPED)
    .every((shot) => isKeptAndFresh(shot, now));
}

export function decideEndingWithoutVideo(input: ProjectEndingInput): ProjectEnding {
  const canRetry =
    input.project.assembleAttempts < input.maxAssembleAttempts &&
    canAssembleFromKept(input.shots, input.now);
  if (canRetry) {
    return { outcome: ProjectEndingOutcome.RETRY_ASSEMBLE };
  }
  return {
    outcome: ProjectEndingOutcome.REFUND_NO_VIDEO,
    refundMicroUsd: sumMicroUsd(input.shots.map((shot) => shot.chargedMicroUsd)),
    platformLossMicroUsd: sumMicroUsd(input.shots.map((shot) => shot.vendorCostMicroUsd)),
  };
}
