import type { AssembledContext } from './context.types';
import type { LlmResponse, ThreadSettings } from './execution.types';
import type { PaygCallOptions } from './payg.types';

/** The chat chokepoint a storyboard call goes through, so its token cost is held and settled like an answer. */
export type DirectorModelCaller = (
  provider: string,
  model: string,
  context: AssembledContext,
  startTime: number,
  usedFallback: boolean,
  threadSettings: ThreadSettings | undefined,
  routingMode: string | undefined,
  executionOptions: undefined,
  tokenContext: undefined,
  paygCall: PaygCallOptions,
) => Promise<LlmResponse>;

export interface DirectorModelArgs {
  context: AssembledContext;
  routingMode: string | undefined;
  callProvider: DirectorModelCaller;
}
