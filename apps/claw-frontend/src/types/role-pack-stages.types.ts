import type { NarrationEntry } from './narration.types';
import type { OrchestrationStage } from './orchestration.types';

// Return shape of useRolePackStages — exposes the live timeline rows
// the OrchestrationStageTimeline expects, and the run's work log from the
// same stream. The hook intentionally does NOT report errors here; the
// controller hook surfaces error UI from the polling result + the mutation error.
export type UseRolePackStagesResult = {
  stages: OrchestrationStage[];
  narration: NarrationEntry[];
};
