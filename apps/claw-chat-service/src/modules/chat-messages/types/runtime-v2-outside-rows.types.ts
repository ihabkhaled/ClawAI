/** A stored TOOL row, as far as the outside-text rule reads it. */
export type RuntimeV2ToolRow = { content: string; metadata: unknown };

/** One tool call of an agent run: what was asked, and what came back once it did. */
export type RuntimeV2ToolExchange = {
  request?: Record<string, unknown>;
  result?: Record<string, unknown>;
};
