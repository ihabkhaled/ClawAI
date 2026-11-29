import { HighlightError } from '../../contracts/errors/highlight.error';

/**
 * What the engine may log about a thrown value: a stable code or the error's class name. Never its
 * message, which can quote a source link, tool output or model text.
 */
export function describeSafeError(error: unknown): string {
  if (error instanceof HighlightError) return error.code;
  return error instanceof Error ? error.name : typeof error;
}
