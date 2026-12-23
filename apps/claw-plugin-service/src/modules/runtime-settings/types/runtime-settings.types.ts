/** The admin settings the runtime reads on each call, each already range-checked or defaulted. */
export type RuntimeSettings = {
  userServersEnabled: boolean;
  requireApproval: boolean;
  callTimeoutMs: number;
  maxResultBytes: number;
  ratePerMinute: number;
  concurrentPerUser: number;
  /** consent.askBeforeRead: a connected account's first read asks, like a write. */
  askBeforeRead: boolean;
};

export type RuntimeSettingRow = { key: string; value: unknown };

/** The tool loop caps a chat message runs under. */
export type LoopLimits = { maxRounds: number; maxCallsPerTurn: number };

/** What the coding agent's tool list carries: totals, list caps and the length of the texts it shows a model. */
export type AgentToolsSettings = {
  toolsMax: number;
  descriptionMaxChars: number;
  labelMaxChars: number;
  installsMax: number;
  serversMax: number;
};

/** MCP authorization discovery: a per-request time cap and how long its result is kept. */
export type OAuthDiscoverySettings = { timeoutMs: number; cacheHours: number };
