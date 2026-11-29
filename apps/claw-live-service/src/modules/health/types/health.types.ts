import type { HealthCheckStatus } from '@claw/shared-types';

import type { HighlightEngineState } from '../../highlights/contracts/enums/highlight-engine-state.enum';

export type HealthStatus = {
  status: HealthCheckStatus;
  timestamp: string;
  service: string;
  database: 'up' | 'down';
  /** The Highlight engine of this process; absent while the engine package is not installed. */
  highlights?: HighlightEngineState;
};
