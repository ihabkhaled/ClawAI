import type { HighlightStage } from '@claw/shared-types';

import { HIGHLIGHT_STAGE_RULES } from '../../contracts/constants/highlight-stage.constants';
import type { HighlightStageProgressRow } from '../types/highlight-engine.types';

/**
 * Whole-job percentage (architecture 2.3): the weights of the finished stages plus the current
 * stage's weight times its ended share, rounded down. It never goes below `previous`, so a wave that
 * is planned later or a rewound stage cannot move the bar back.
 */
export function highlightProgressPercent(input: {
  previous: number;
  stages: readonly HighlightStageProgressRow[];
  current: { stage: HighlightStage; unitsDone: number; unitsTotal: number } | null;
}): number {
  const { previous, stages, current } = input;
  const finished = stages
    .filter((row) => row.finished && row.stage !== current?.stage)
    .reduce((sum, row) => sum + HIGHLIGHT_STAGE_RULES[row.stage].weight, 0);
  const share =
    current === null || current.unitsTotal === 0
      ? 0
      : Math.min(1, current.unitsDone / current.unitsTotal);
  const partial = current === null ? 0 : HIGHLIGHT_STAGE_RULES[current.stage].weight * share;
  return Math.min(100, Math.max(previous, Math.floor(finished + partial)));
}
