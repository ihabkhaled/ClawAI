import { APPROX_CHARS_PER_TOKEN } from '../../../common/constants/execution.constants';
import type { ChatMessage } from '../../../generated/prisma';
import {
  RUNTIME_V2_FIT_LAST_ROWS,
  RUNTIME_V2_FIT_RECENT_ROWS,
  RUNTIME_V2_FIT_SHORTENED_NOTE,
  RUNTIME_V2_FIT_TAIL_CHARACTERS,
  RUNTIME_V2_FIT_TAIL_PASSES,
  RUNTIME_V2_FIT_TRIMMED_NOTE,
} from '../constants/runtime-v2-input-limit.constants';
import type { AssembledContext } from '../types/context.types';
import type { PromptMeasure } from '../types/runtime-v2-input-limit.types';
import { shortenToBudget } from './history-budget.utility';
import { estimateTokensFromText } from './token-estimator.utility';

/**
 * Fits one agent turn into the plan's per-call input limit, the way a turn is
 * already fitted to a model's window: the oldest steps go first, then the newest
 * tool result is shortened. The run's task and its current step always stay.
 * A prompt whose fixed part alone is over the limit is returned still over it,
 * and the server refuses it as before.
 */
export function fitContextToInputLimit(
  context: AssembledContext,
  limit: number,
  measure: PromptMeasure,
  pinnedMessageId: string,
): AssembledContext {
  if (measure(context) <= limit) return context;
  const noted: AssembledContext = {
    ...context,
    systemPromptTail: [RUNTIME_V2_FIT_TRIMMED_NOTE, context.systemPromptTail]
      .filter(Boolean)
      .join('\n\n'),
  };
  const recent = dropOldest(noted, limit, measure, pinnedMessageId, RUNTIME_V2_FIT_RECENT_ROWS);
  const tail = shortenTail(recent, limit, measure, RUNTIME_V2_FIT_TAIL_CHARACTERS);
  const last = dropOldest(tail, limit, measure, pinnedMessageId, RUNTIME_V2_FIT_LAST_ROWS);
  return shortenTail(shortenHistory(last, limit, measure), limit, measure, 0);
}

function dropOldest(
  context: AssembledContext,
  limit: number,
  measure: PromptMeasure,
  pinnedMessageId: string,
  keepNewest: number,
): AssembledContext {
  let current = context;
  while (measure(current) > limit) {
    const rows: ChatMessage[] = current.threadMessages;
    const index = rows.findIndex(
      (row, position) => position < rows.length - keepNewest && row.id !== pinnedMessageId,
    );
    if (index === -1) return current;
    current = { ...current, threadMessages: rows.filter((_, position) => position !== index) };
  }
  return current;
}

/** Cuts the end of the tail (the newest tool result), never below `floor` characters. */
function shortenTail(
  context: AssembledContext,
  limit: number,
  measure: PromptMeasure,
  floor: number,
): AssembledContext {
  const full = context.systemPromptTail ?? '';
  let kept = full.length;
  let current = context;
  for (let pass = 0; pass < RUNTIME_V2_FIT_TAIL_PASSES; pass += 1) {
    const excess = measure(current) - limit;
    // The note and the result's first line survive even a floor of zero.
    const lowest = Math.max(floor, RUNTIME_V2_FIT_TRIMMED_NOTE.length * 2);
    if (excess <= 0 || kept <= lowest) return current;
    const cut = excess * APPROX_CHARS_PER_TOKEN + RUNTIME_V2_FIT_SHORTENED_NOTE.length;
    kept = Math.max(lowest, kept - cut);
    current = {
      ...context,
      systemPromptTail: `${full.slice(0, kept)}${RUNTIME_V2_FIT_SHORTENED_NOTE}`,
    };
  }
  return current;
}

function shortenHistory(
  context: AssembledContext,
  limit: number,
  measure: PromptMeasure,
): AssembledContext {
  const excess = measure(context) - limit;
  if (excess <= 0) return context;
  const history = context.threadMessages.reduce(
    (sum, row) => sum + estimateTokensFromText(row.content),
    0,
  );
  return {
    ...context,
    threadMessages: shortenToBudget(context.threadMessages, history - excess),
  };
}
