import type { TokenLedgerContext } from '@claw/shared-types';

import type { LongIoPolicy } from '../../../common/enums/long-io-policy.enum';
import type { AssembledContext } from './context.types';
import type { LlmResponse, ThreadSettings } from './execution.types';
import type { LongLane, LongStream } from './long-input.types';

/** One model of a surface, about to answer from the context the shared gateway built. */
export type SurfaceFitRequest = {
  context: AssembledContext;
  provider: string;
  model: string;
  threadSettings: ThreadSettings | undefined;
  policy: LongIoPolicy;
  /** The user's request when the context holds no user turn to read it from. */
  fallbackRequest?: string | undefined;
};

/** The context fitted to this model's own window, and the settings that name that window. */
export type SurfaceFit = {
  context: AssembledContext;
  threadSettings: ThreadSettings | undefined;
};

/** Reading before a model's answer call. */
export type SurfaceReadRequest = SurfaceFitRequest & {
  routingMode?: string | undefined;
  ledgerContext: TokenLedgerContext;
  /**
   * Prefix of every metered reading request id; unique per model of a run. Short: the meter refuses a request id
   * longer than 128 characters.
   */
  requestKey: string;
  lane?: LongLane | undefined;
  stream?: LongStream | undefined;
  /** How many models read at once in this run: they share the run's part budget. */
  readingLanes?: number | undefined;
  /** Already fitted by `fit` (Compare fits before it reserves credit): not fitted twice. */
  fitted?: SurfaceFit | undefined;
  /** Reuse notes this model already took in this run (labs ask the same model several times). */
  shareNotes?: boolean | undefined;
};

/** Continuing a cut answer on the surface's own call. */
export type SurfaceFinishRequest = {
  response: LlmResponse;
  /** The context the cut answer was written from. */
  context: AssembledContext;
  policy: LongIoPolicy;
  lane?: LongLane | undefined;
  /** Asks the same model for the rest, given the context with the partial answer in it. */
  next: (context: AssembledContext) => Promise<LlmResponse>;
};
