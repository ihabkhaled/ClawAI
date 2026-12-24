import type { VideoShot } from '../../../generated/prisma';
import { VIDEO_END_CODES } from '../constants/video-project-runtime.constants';

/** True once any step of the project was refused because the user's monthly plan limit is reached. */
export function reachedPlanLimit(shots: readonly Pick<VideoShot, 'errorCode'>[]): boolean {
  return shots.some((shot) => shot.errorCode === VIDEO_END_CODES.PLAN_LIMIT);
}
