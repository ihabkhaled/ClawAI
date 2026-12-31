import type { ModelTurnKind } from '../enums/model-turn-kind.enum';
import type { NormalizedToolCall } from './provider-tool.types';
import type { RequestedTool } from './search-continuation.types';

/** What is known about a turn. An `LlmResponse` fits as it is. */
export type ModelTurnInput = Readonly<{
  content: string;
  reasoning?: string | undefined;
  finishReason?: string | undefined;
  toolCalls?: readonly NormalizedToolCall[] | undefined;
  requestedTools?: readonly RequestedTool[] | undefined;
  /** A tool call the output limit cut and the reader did not keep. */
  toolCallCut?: boolean | undefined;
  /** A stream that was stopped, before its finish reason says so. */
  cancelled?: boolean | undefined;
}>;

export type ModelTurnOutcome = Readonly<{
  kind: ModelTurnKind;
  /** True when there is text beyond whitespace. */
  hasText: boolean;
  /** The provider said the output limit ended the turn, whatever else came back. */
  cutOff: boolean;
  /** The calls to run: filled only for `TOOL_REQUEST`. */
  toolCalls: readonly NormalizedToolCall[];
}>;
