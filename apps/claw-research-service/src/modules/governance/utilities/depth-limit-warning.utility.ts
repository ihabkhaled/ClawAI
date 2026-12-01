import { DEPTH_LIMIT_WARNINGS } from '../constants/research-governance.constants';
import type { ResearchDepthLimitReason } from '../enums/research-depth-limit-reason.enum';

/** The bundle warning of a lowered depth; nothing when the asked depth was kept. */
export const depthLimitWarnings = (
  depth: number | null,
  reason: ResearchDepthLimitReason | null,
): string[] =>
  reason === null
    ? []
    : [
        `Research depth was limited to level ${String(depth)}: ${new Map(Object.entries(DEPTH_LIMIT_WARNINGS)).get(reason) ?? reason}.`,
      ];
