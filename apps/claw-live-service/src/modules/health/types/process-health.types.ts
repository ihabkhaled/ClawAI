import type { ProcessHealthState } from '../enums/process-health-state.enum';

/** `services` rows of the processes live-service reports. A missing key is "not measured". */
export type ProcessHealthReport = Record<string, ProcessHealthState>;
