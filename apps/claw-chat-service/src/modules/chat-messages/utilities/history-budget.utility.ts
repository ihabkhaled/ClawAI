import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { HISTORY_MIN_MESSAGE_CHARS } from '../constants/evidence-fit.constants';
import { APPROX_CHARS_PER_TOKEN } from '../../../common/constants/execution.constants';

/**
 * Shortens messages so their total fits a token budget.
 *
 * Only used when the turn floor already overspent: the selection is kept (a
 * short conversation beats an isolated question), and every message but the
 * newest is cut evenly. The newest message is the question being answered; it
 * gets whatever the others leave, and at least HISTORY_MIN_MESSAGE_CHARS.
 *
 * When older TOOL rows exist, what the user and the assistant wrote stays whole
 * while it fits in half of what the newest leaves, so a long task is not cut to
 * make room for tool records. The TOOL rows share the rest evenly.
 *
 * `windowTokens` is what the model's window alone would give history. A plan's
 * input limit may make `budgetTokens` smaller, but only the window ever cuts the
 * newest message: a plan room is applied only when that message fits it.
 */
export function shortenToBudget(
  messages: ChatMessage[],
  budgetTokens: number,
  windowTokens = budgetTokens,
): ChatMessage[] {
  const budgetChars = Math.max(0, budgetTokens) * APPROX_CHARS_PER_TOKEN;
  const total = messages.reduce((sum, message) => sum + message.content.length, 0);
  if (total <= budgetChars || messages.length === 0) {
    return messages;
  }
  const newest = messages.at(-1);
  if (newest === undefined) {
    return messages;
  }
  const older = messages.slice(0, -1);
  const windowChars = Math.max(0, windowTokens) * APPROX_CHARS_PER_TOKEN;
  const newestChars =
    total <= windowChars
      ? newest.content.length
      : Math.max(
          HISTORY_MIN_MESSAGE_CHARS,
          Math.min(newest.content.length, Math.floor(windowChars / 2)),
        );
  const rest = budgetChars - newestChars;
  const toolRows = older.filter((message) => message.role === MessageRole.TOOL);
  let perOther = evenShare(rest, older.length);
  let perTool = perOther;
  if (toolRows.length > 0) {
    const otherRows = older.filter((message) => message.role !== MessageRole.TOOL);
    const otherChars = otherRows.reduce((sum, message) => sum + message.content.length, 0);
    const half = Math.floor(rest / 2);
    const othersFit = otherChars <= half;
    perOther = othersFit ? Number.POSITIVE_INFINITY : evenShare(half, otherRows.length);
    perTool = evenShare(rest - (othersFit ? otherChars : half), toolRows.length);
  }
  const shortened = older.map((message) =>
    cut(message, message.role === MessageRole.TOOL ? perTool : perOther),
  );
  return [...shortened, cut(newest, newestChars)];
}

function evenShare(chars: number, count: number): number {
  return count === 0 ? 0 : Math.max(HISTORY_MIN_MESSAGE_CHARS, Math.floor(chars / count));
}

function cut(message: ChatMessage, maxChars: number): ChatMessage {
  return message.content.length <= maxChars
    ? message
    : {
        ...message,
        content: `${message.content.slice(0, maxChars)}\n[...shortened to fit the model's context window...]`,
      };
}
