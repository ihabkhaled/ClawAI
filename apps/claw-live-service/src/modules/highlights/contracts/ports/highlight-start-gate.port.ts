/** Asked once before a new job's first vendor call: the plan's monthly money limit. */
export type HighlightStartGatePort = {
  /** Throws the refusal (the plan limit, or "billing unavailable"). */
  assertMayStart(userId: string): Promise<void>;
};
