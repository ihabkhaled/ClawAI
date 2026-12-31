import type { InputJsonValue } from '../../contracts/types/highlight-json.types';
import type { z } from 'zod';

import { HIGHLIGHT_MODEL_REPLY_MAX_CHARS } from '../constants/highlight-models.constants';
import type { HighlightParsedReply } from '../types/highlight-models.types';

/**
 * The JSON value inside a reply, from its first `{` or `[` to its last matching closer, so a code
 * fence or a sentence around it is ignored. Two index scans: linear on any input.
 */
export function highlightJsonSlice(content: string): string | null {
  const objectStart = content.indexOf('{');
  const arrayStart = content.indexOf('[');
  const useArray = arrayStart !== -1 && (objectStart === -1 || arrayStart < objectStart);
  const start = useArray ? arrayStart : objectStart;
  const end = content.lastIndexOf(useArray ? ']' : '}');
  return start === -1 || end <= start ? null : content.slice(start, end + 1);
}

/** A model reply is untrusted: bounded, parsed as JSON and accepted only by the caller's schema. */
export function parseHighlightReply<TReply>(
  content: string,
  schema: z.ZodType<TReply>,
): HighlightParsedReply<TReply> {
  if (content.length > HIGHLIGHT_MODEL_REPLY_MAX_CHARS) return { ok: false };
  const slice = highlightJsonSlice(content);
  if (slice === null) return { ok: false };
  try {
    const parsed = schema.safeParse(JSON.parse(slice));
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
  } catch {
    // Broken JSON, or nesting too deep to walk.
    return { ok: false };
  }
}

/** Exactly what a Json column keeps. */
export function highlightStorableReply(value: unknown): InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as InputJsonValue;
}
