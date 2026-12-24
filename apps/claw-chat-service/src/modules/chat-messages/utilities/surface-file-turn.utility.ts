import type { ParallelResponse } from '../types/parallel.types';
import type { SurfaceFileTurnAnswer } from '../types/surface-file-turn.types';

/** Compare's send shape for a file answer: no lane ran. */
export function fileSendCompareResponse(answer: SurfaceFileTurnAnswer): ParallelResponse {
  return {
    ...answer,
    responses: [],
    totalLatencyMs: 0,
    completedCount: 0,
    failedCount: 0,
    judgeEnabled: false,
    judgeModel: null,
  };
}
