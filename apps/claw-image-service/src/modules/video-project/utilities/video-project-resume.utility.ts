import { VideoShotKind, VideoShotStatus } from '../../../generated/prisma';
import { ShotAction } from '../enums/video-project.enums';
import type {
  ResumePlan,
  ResumePlanInput,
  ShotPlanItem,
  VideoShotState,
} from '../types/video-project.types';
import { isStepComplete } from './video-project-transitions.utility';

function holdIsOpen(shot: VideoShotState, now: Date): boolean {
  return (
    shot.holdReservationId !== null &&
    shot.holdExpiresAt !== null &&
    shot.holdExpiresAt.getTime() > now.getTime()
  );
}

function actionOnFailure(shot: VideoShotState, maxRemakes: number): ShotAction {
  if (shot.remakes < maxRemakes) {
    return ShotAction.REMAKE;
  }
  return shot.kind === VideoShotKind.FILMED ? ShotAction.DRAW_INSTEAD : ShotAction.GIVE_UP;
}

function actionWhileRunning(shot: VideoShotState): ShotAction {
  if (shot.providerOperationId !== null) {
    return ShotAction.POLL_VENDOR;
  }
  return shot.vendorCalledAt === null
    ? ShotAction.CALL_VENDOR
    : ShotAction.MARK_UNKNOWN_AND_RELEASE;
}

export function actionForShot(
  shot: VideoShotState,
  now: Date,
  maxRemakes: number,
  stopping: boolean,
): ShotAction {
  if (shot.kind === VideoShotKind.DRAWN) {
    return ShotAction.NONE;
  }
  switch (shot.status) {
    case VideoShotStatus.PENDING:
      return stopping ? ShotAction.SKIP : ShotAction.TAKE_HOLD;
    case VideoShotStatus.HELD:
      return stopping ? ShotAction.RELEASE_HOLD_AND_SKIP : ShotAction.CALL_VENDOR;
    case VideoShotStatus.RUNNING:
      return stopping && shot.providerOperationId !== null
        ? ShotAction.WAIT_KEEP_AND_SETTLE
        : actionWhileRunning(shot);
    case VideoShotStatus.STORED:
      return holdIsOpen(shot, now) ? ShotAction.SETTLE : ShotAction.RESERVE_AGAIN_THEN_SETTLE;
    case VideoShotStatus.FAILED:
      return stopping ? ShotAction.SKIP : actionOnFailure(shot, maxRemakes);
    case VideoShotStatus.SETTLED:
    case VideoShotStatus.SKIPPED:
      return ShotAction.NONE;
  }
}

export function planResume(input: ResumePlanInput): ResumePlan {
  const stopping = input.project.stopRequestedAt !== null;
  const shotActions: ShotPlanItem[] = input.shots.map((shot) => ({
    shotId: shot.id,
    action: actionForShot(shot, input.now, input.maxRemakesPerShot, stopping),
  }));
  return {
    stopping,
    step: input.project.step,
    shotActions,
    stepComplete: isStepComplete(input.project.step, input.shots),
  };
}
