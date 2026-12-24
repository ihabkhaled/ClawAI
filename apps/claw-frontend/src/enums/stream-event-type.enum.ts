export enum StreamEventType {
  CHUNK = 'chunk',
  LIFECYCLE = 'lifecycle',
  CONTENT_DELTA = 'content_delta',
  REASONING_DELTA = 'reasoning_delta',
  METRICS = 'metrics',
  USAGE = 'usage',
  REQUEST_ACCEPTED = 'request_accepted',
  ROUTER_STARTED = 'router_started',
  ROUTER_COMPLETED = 'router_completed',
  TOOL_STARTED = 'tool_started',
  TOOL_COMPLETED = 'tool_completed',
  RESEARCH_STARTED = 'research_started',
  RESEARCH_COMPLETED = 'research_completed',
  // The model only promised a search (ADR-227): its promise is stored, the live text is cleared and the page
  // keeps waiting while the search runs and the answer streams. Never a terminal frame.
  SEARCH_CONTINUATION = 'search_continuation',
  // Frames up to `sequence` left the server's replay buffer before this reader got them (ADR-287).
  REPLAY_TRUNCATED = 'replay_truncated',
  // What the model said before it called a tool: its own bubble above the answer. Never a terminal frame.
  ASSISTANT_SEGMENT = 'assistant_segment',
  DONE = 'done',
  ERROR = 'error',
  FALLBACK_ATTEMPT = 'fallback_attempt',
  JUDGE_EVALUATING = 'judge_evaluating',
  PROVIDER_SELECTED = 'provider_selected',
  MODEL_PROGRESS = 'model_progress',
  RESPONSE_STREAMING = 'response_streaming',
  // The answer was shortened to fit the user's remaining pay-as-you-go credit.
  // Its own frame rather than a generic progress stage, because a silently
  // truncated reply reads as the model being bad instead of the wallet
  // being nearly empty. Mirrors chat-service's StreamEventType.
  PAYG_CREDIT_CLAMPED = 'payg_credit_clamped',
  // One line of the turn's narrated work log (plan, crawl, search, back to the AI).
  NARRATION = 'narration',
  PLUGIN_CONSENT_REQUESTED = 'plugin_consent_requested',
  PLUGIN_CONSENT_RESOLVED = 'plugin_consent_resolved',
  // A platform the answer needs is not connected yet: the turn waits on a connect card.
  PLUGIN_CONNECT_REQUESTED = 'plugin_connect_requested',
  PLUGIN_CONNECT_RESOLVED = 'plugin_connect_resolved',
}
