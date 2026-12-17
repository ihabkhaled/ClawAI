import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  isUnderLoadPressure,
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

  /** True when the host is too busy for the worker to start more work (it slows down, never fails). */
  underLoadPressure(limits: DeepWorkerLimits = this.current()): boolean {
    return isUnderLoadPressure(limits);
  }

  /** True when the worker should not start more work for lack of memory. */
  underMemoryPressure(limits: DeepWorkerLimits = this.current()): boolean {
    return isUnderMemoryPressure(limits);
  }
}
