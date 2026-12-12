// Native Ollama `tool_calls` shape emitted on /api/chat responses.
// Reference: https://docs.ollama.com/capabilities/web-search
//
// We only model the fields the client actually consumes — `id` to
// correlate the matching `tool` message, `function.name` to dispatch to
// web_search vs. web_fetch, and `function.arguments` (parsed) to carry
// the {query} or {url} payload.

export type OllamaCloudToolFunctionCall = {
  name: string;
  arguments: Record<string, unknown>;
};

export type OllamaCloudToolCall = {
  id?: string;
  type?: string;
  function: OllamaCloudToolFunctionCall;
};

// One turn of the agentic loop, persisted on the assistant message
// metadata under `toolTranscript` so the FE can render an expandable
// "Used X web tools" trace.
export type OllamaToolTranscriptTurn = {
  turn: number;
  tool: string;
  args: Record<string, unknown>;
  resultPreview: string;
  durationMs: number;
  ok: boolean;
  error?: string;
};

// Cumulative transcript stored on metadata.toolTranscript.
//
// `gracefullyWrapped` is set in tandem with `capReached`: when the loop
// hits the iteration / total-timeout cap, the chat-service issues ONE
// final tool-less POST asking the model to synthesize an answer from
// the evidence already gathered. If that wrap-up POST succeeds, the
// `content` field returned by `runOllamaCloudToolLoop` is the
// synthesized answer AND `gracefullyWrapped=true`. If the wrap-up POST
// fails (network/model error), the loop falls back to the previous
// behaviour of returning the partial accumulated content with
// `gracefullyWrapped=false` so the FE can render a clear error hint
// instead of a misleading "complete" answer.
export type OllamaToolTranscript = {
  turns: OllamaToolTranscriptTurn[];
  iterations: number;
  capReached: boolean;
  gracefullyWrapped?: boolean;
  totalDurationMs: number;
};

// Ollama Cloud tool descriptor exposed to the model in the `tools` field
// of /api/chat. Same JSON-schema shape OpenAI uses; Ollama Cloud's
// /api/chat endpoint accepts it natively.
export type OllamaCloudToolDefinition = {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

// Options for the research-service-backed web_fetch (executeResearchWebFetch).
export type ExecuteResearchWebFetchOptions = {
  /** Test seam only; production callers omit it and the gateway reads the configured URL. */
  researchServiceUrl?: string;
  userId: string;
  timeoutMs?: number;
  /** Called immediately before a validated fetch is requested (feature-usage accounting). */
  onDispatch?: () => Promise<void>;
  /** The turn's web Stop: a fetch it beat to the network is not sent or counted, one in flight is closed. */
  signal?: AbortSignal | undefined;
};

/**
 * The credit holds of one agentic loop, one per paid turn. The loop records its
 * tokens once, so auth may skip that record's usage row only when EVERY metered
 * turn wrote and settled its own.
 */
export type ToolLoopHoldLedger = {
  settled: string[];
  /** Metered turns whose credit finalize did not settle. */
  unsettled: number;
};

// Options bag for executeOllamaCloudToolCall — passes the connector
// base URL, decrypted apiKey, and per-call timeout into the runner so
// it can dispatch the tool against /api/web_search or /api/web_fetch.
export type ExecuteOllamaCloudToolCallOptions = {
  baseUrl: string;
  apiKey: string;
  timeoutMs: number;
  /** Called immediately before a validated tool request reaches the network. */
  onDispatch?: () => Promise<void>;
  /** The turn's web Stop: a hosted request in flight is aborted by it. */
  signal?: AbortSignal | undefined;
};

// Options for the research-gateway-backed web_search (executeResearchWebSearch, ADR-212).
export type ExecuteResearchWebSearchOptions = {
  userId: string;
  /** Feature-usage accounting for the HOSTED fallback only: research-service records its own provider calls (no double count). */
  onDispatch?: () => Promise<void>;
  /** The hosted Ollama Cloud search, used ONLY when research-service is down or has no provider. */
  hosted: ExecuteOllamaCloudToolCallOptions;
};
