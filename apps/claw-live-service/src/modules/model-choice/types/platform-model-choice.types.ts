import type { PlatformModelChoiceProblem } from '../enums/platform-model-choice-problem.enum';

/** One entry of a platform-paid model chain, as a policy stores it. */
export type PlatformModelEntry = { connector: string; model: string; style: string };

/** One chain of a policy about to be saved, next to what the active version holds. */
export type PlatformModelChain = {
  /** The chain's field path in the policy, for the error list. */
  path: string;
  /** True when every model of the chain is sent images. */
  needsVision: boolean;
  /** True when every model of the chain is sent audio: it must hear, on a connector file-service calls. */
  needsAudio?: boolean;
  next: readonly PlatformModelEntry[];
  saved: readonly PlatformModelEntry[];
};

/** An entry the active version does not already hold in the same chain. */
export type PlatformModelChange = {
  field: string;
  needsVision: boolean;
  needsAudio?: boolean;
  entry: PlatformModelEntry;
};

export type PlatformModelChoiceRefusal = {
  problem: PlatformModelChoiceProblem;
  fields: string[];
};
