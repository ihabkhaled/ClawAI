import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  isUnderMemoryPressure,
  readDeepWorkerLimits,
} from '../utilities/deep-worker-limits.utility';
import type { DeepWorkerLimits } from '../types/deep-research.types';

/** The deep research worker's limits, read from the settings registry (cached, never the database per call). */
@Injectable()
export class DeepWorkerLimitsService {
  constructor(@Optional() private readonly reader?: CachedSettingsReader) {}

  current(): DeepWorkerLimits {
    return readDeepWorkerLimits(this.reader);
  }

  /** True when the worker should not start more work for lack of memory. */
  underMemoryPressure(limits: DeepWorkerLimits = this.current()): boolean {
    return isUnderMemoryPressure(limits);
  }
}
