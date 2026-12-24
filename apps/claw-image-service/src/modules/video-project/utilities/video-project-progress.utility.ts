import { VideoProjectStatus } from '../../../generated/prisma';
import { VIDEO_PROJECT_STEP_ORDER } from '../constants/video-project.constants';
import type { VideoProjectState, VideoShotState } from '../types/video-project.types';
import { isShotFinished, shotsOfStep, stepIndex } from './video-project-transitions.utility';

export function progressPercent(
  project: Pick<VideoProjectState, 'status' | 'step'>,
  shots: readonly VideoShotState[],
): number {
  if (project.status === VideoProjectStatus.COMPLETED) {
    return 100;
  }
  if (project.status === VideoProjectStatus.DRAFT) {
    return 0;
  }
  const inStep = shotsOfStep(project.step, shots);
  const fraction = inStep.length === 0 ? 0 : inStep.filter(isShotFinished).length / inStep.length;
  const percent = Math.floor(
    ((stepIndex(project.step) + fraction) / VIDEO_PROJECT_STEP_ORDER.length) * 100,
  );
  return Math.min(99, Math.max(0, percent));
}
