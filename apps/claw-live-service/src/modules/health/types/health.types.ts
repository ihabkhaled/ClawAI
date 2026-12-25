import type { HealthCheckStatus } from '@claw/shared-types';

import type { HighlightEngineState } from '../../highlights/contracts/enums/highlight-engine-state.enum';
import type { HighlightScannerHealthReport } from '../../highlights/upload-check/types/highlight-upload-check.types';
import type { ProcessHealthState } from '../enums/process-health-state.enum';

/** `services` holds the upload scanner's rows and the process rows; the signature age is the scanner's. */
export type HealthStatus = Omit<HighlightScannerHealthReport, 'services'> & {
  services?: Record<string, 'up' | 'down' | 'disabled' | ProcessHealthState>;
  status: HealthCheckStatus;
  timestamp: string;
  service: string;
  database: 'up' | 'down';
  /** The Highlight engine of this process; absent while the engine package is not installed. */
  highlights?: HighlightEngineState;
};
