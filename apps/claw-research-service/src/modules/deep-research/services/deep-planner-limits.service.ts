import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { readDeepPlannerLimits } from '../utilities/deep-planner-limits.utility';
import type { DeepPlannerLimits } from '../types/deep-planner.types';

/** The planner, notes, gap and hand-over limits, read from the settings registry (cached, never the database per call). */
@Injectable()
export class DeepPlannerLimitsService {
  constructor(@Optional() private readonly reader?: CachedSettingsReader) {}

  current(): DeepPlannerLimits {
    return readDeepPlannerLimits(this.reader);
  }
}
