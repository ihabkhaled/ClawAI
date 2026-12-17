import { Injectable, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  DEFAULT_DEEP_ADMISSION_LIMITS,
  readDeepAdmissionLimits,
} from '../utilities/deep-admission-limits.utility';
import type { DeepAdmissionLimits } from '../types/deep-admission.types';

/** The admission and settlement numbers, from the settings registry (cached, never the database per call). */
@Injectable()
export class DeepAdmissionLimitsService {
  constructor(@Optional() private readonly reader?: CachedSettingsReader) {}

  current(): DeepAdmissionLimits {
    return this.reader === undefined
      ? { ...DEFAULT_DEEP_ADMISSION_LIMITS }
      : readDeepAdmissionLimits(this.reader);
  }
}
