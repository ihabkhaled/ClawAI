export type HighlightGatewayAnswer = {
  status: number;
  /** The parsed JSON body, or null when it is not JSON. */
  body: unknown;
};

export type HighlightGatewayCallOptions = {
  timeoutMs: number;
  signal?: AbortSignal;
};

/** One cheap question that only the restricted role over the migrated tables can answer. */
export type HighlightWorkerDatabaseProbe = {
  probe(): Promise<void>;
};
