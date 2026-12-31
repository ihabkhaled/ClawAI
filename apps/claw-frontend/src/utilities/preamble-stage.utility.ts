import { PREAMBLE_PROGRESS_TYPES } from '@/constants/progress.constants';
import { VisibleProgressStageStatus } from '@/enums';
import type { VisibleProgressStage } from '@/types';

/** The stages with the opening steps marked done; the same array when none was still running. */
export function completePreamble(stages: VisibleProgressStage[]): VisibleProgressStage[] {
  const isOpen = (stage: VisibleProgressStage): boolean =>
    stage.status === VisibleProgressStageStatus.ACTIVE && PREAMBLE_PROGRESS_TYPES.has(stage.type);
  return stages.some(isOpen)
    ? stages.map((stage) =>
        isOpen(stage) ? { ...stage, status: VisibleProgressStageStatus.COMPLETED } : stage,
      )
    : stages;
}
