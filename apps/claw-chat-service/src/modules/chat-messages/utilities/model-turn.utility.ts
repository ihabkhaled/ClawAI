import { ANTHROPIC_PAUSED_FINISH_REASON } from '../constants/anthropic-native-transport.constants';
import {
  MODEL_TURN_CANCELLED_FINISH_REASON,
  MODEL_TURN_LENGTH_FINISH_REASONS,
  MODEL_TURN_REFUSAL_FINISH_REASONS,
} from '../constants/model-turn.constants';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import type { ModelTurnInput, ModelTurnOutcome } from '../types/model-turn.types';
import { isSearchToolName } from './pending-search.utility';
import { isProviderErrorResponse } from './provider-error-response.utility';

/**
 * The one judgement of a model turn. Every consumer (tool loops, Runtime V2, the stream and buffered reply readers,
 * the continuers) asks this instead of reading `content`, `toolCalls` and `finishReason` its own way.
 *
 * The order is the rule: a stop beats everything, a tool request beats its own text, a turn with no text is judged
 * on why it has none, and only then does the finish reason qualify the text. A thrown provider failure is not a
 * turn and does not come here.
 */
export function classifyModelTurn(turn: ModelTurnInput): ModelTurnOutcome {
  const kind = resolveKind(turn);
  return {
    kind,
    hasText: turn.content.trim().length > 0,
    cutOff: MODEL_TURN_LENGTH_FINISH_REASONS.has(turn.finishReason ?? ''),
    toolCalls: kind === ModelTurnKind.TOOL_REQUEST ? (turn.toolCalls ?? []) : [],
  };
}

/** True when the turn gave the user nothing and asked for nothing, and nobody stopped it. */
export function isUnansweredTurn(outcome: ModelTurnOutcome): boolean {
  return (
    outcome.kind === ModelTurnKind.EMPTY ||
    outcome.kind === ModelTurnKind.REASONING_ONLY ||
    (outcome.kind === ModelTurnKind.REFUSED && !outcome.hasText)
  );
}

function resolveKind(turn: ModelTurnInput): ModelTurnKind {
  if (turn.cancelled === true || turn.finishReason === MODEL_TURN_CANCELLED_FINISH_REASON) {
    return ModelTurnKind.CANCELLED;
  }
  if ((turn.toolCalls?.length ?? 0) > 0) return ModelTurnKind.TOOL_REQUEST;
  // Not an empty turn: the model did answer, and asking again the same way would be cut the same way.
  if (turn.toolCallCut === true) return ModelTurnKind.CUT_OFF;
  return turn.content.trim().length === 0 ? silentKind(turn) : textKind(turn);
}

function silentKind(turn: ModelTurnInput): ModelTurnKind {
  if (turn.requestedTools?.some((tool) => isSearchToolName(tool.name)) === true) {
    return ModelTurnKind.SEARCH_REQUEST;
  }
  if (MODEL_TURN_REFUSAL_FINISH_REASONS.has(turn.finishReason ?? '')) return ModelTurnKind.REFUSED;
  return (turn.reasoning?.trim().length ?? 0) > 0
    ? ModelTurnKind.REASONING_ONLY
    : ModelTurnKind.EMPTY;
}

function textKind(turn: ModelTurnInput): ModelTurnKind {
  const finishReason = turn.finishReason ?? '';
  if (isProviderErrorResponse(turn.content)) return ModelTurnKind.PROVIDER_ERROR;
  if (MODEL_TURN_LENGTH_FINISH_REASONS.has(finishReason)) return ModelTurnKind.CUT_OFF;
  if (MODEL_TURN_REFUSAL_FINISH_REASONS.has(finishReason)) return ModelTurnKind.REFUSED;
  return finishReason === ANTHROPIC_PAUSED_FINISH_REASON
    ? ModelTurnKind.PAUSED
    : ModelTurnKind.ANSWERED;
}
