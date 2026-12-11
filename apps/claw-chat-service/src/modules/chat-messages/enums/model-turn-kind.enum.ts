/** What one model turn came back as. Exactly one applies; `classifyModelTurn` is the only thing that decides it. */
export enum ModelTurnKind {
  /** Text, and nothing below applies. */
  ANSWERED = 'ANSWERED',
  /** Asks for one or more of the tools it was offered. Any text beside the calls is not the answer. */
  TOOL_REQUEST = 'TOOL_REQUEST',
  /** No text, only a web search asked for although no tool was offered: the turn continues with it (ADR-227). */
  SEARCH_REQUEST = 'SEARCH_REQUEST',
  /** Text the output limit cut short. */
  CUT_OFF = 'CUT_OFF',
  /** The provider paused the turn (Anthropic `pause_turn`); the text is not finished and nothing resumes it. */
  PAUSED = 'PAUSED',
  /** The model or the provider's filter refused. Any text is the refusal or what got through before it. */
  REFUSED = 'REFUSED',
  /** Nothing at all. */
  EMPTY = 'EMPTY',
  /** The model thought and wrote no answer. */
  REASONING_ONLY = 'REASONING_ONLY',
  /** A 200 reply whose text is the provider's error body. */
  PROVIDER_ERROR = 'PROVIDER_ERROR',
  /** The user pressed Stop, or the caller gave up. Nothing more may be asked of a model for this turn. */
  CANCELLED = 'CANCELLED',
}
