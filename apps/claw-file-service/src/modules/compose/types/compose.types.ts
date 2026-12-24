import type { FileEngineId } from '@claw/shared-types';

import type {
  TransformPlace,
  TransformResult,
} from '../../file-transform/types/file-transform.types';

/** A render waiting for a place: whose it is, and how to tell it the answer. */
export type ComposeWaiter = { userId: string; end: (answer: TransformPlace) => void };

export type ComposeResponse = { result: TransformResult };

export type ComposeCapabilities = {
  enabled: boolean;
  engines: FileEngineId[];
  /** The longest honest answer of one render: the line, the yield to short conversions, the job and its checks. */
  maxWaitMs: number;
};

/** What the render gives way to: the count of short conversion requests that run or wait now. */
export type ShortJobsGauge = { activeCount(): number };

/** A started request: its own signal, and the call that ends it. */
export type ComposeRun = { signal: AbortSignal; end: () => void };
