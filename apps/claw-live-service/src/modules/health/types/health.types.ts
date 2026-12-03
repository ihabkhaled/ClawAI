import type { HealthCheckStatus } from '@claw/shared-types';

import type { HighlightEngineState } from '../../highlights/contracts/enums/highlight-engine-state.enum';
import type { HighlightScannerHealthReport } from '../../highlights/upload-check/types/highlight-upload-check.types';

/** Plus the upload scanner's rows (`services`) and signature age, when the worker has reported them. */
export type HealthStatus = HighlightScannerHealthReport & {
  status: HealthCheckStatus;
  timestamp: string;
  service: string;
  database: 'up' | 'down';
  /** The Highlight engine of this process; absent while the engine package is not installed. */
  highlights?: HighlightEngineState;
};
