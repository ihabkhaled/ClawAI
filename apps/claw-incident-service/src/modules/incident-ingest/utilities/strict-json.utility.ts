import { INCIDENT_JSON_MAX_DEPTH } from '../../incidents/constants/incident-event-contract.constants';
import {
  FORBIDDEN_JSON_KEYS,
  JSON_CLOSERS,
  JSON_OPENERS,
  JSON_SPACES,
  LONE_SURROGATE,
  NESTED_KEY_SEPARATOR,
  NUL_CHARACTER,
  OPERATOR_KEY_PREFIX,
} from '../constants/incident-ingest.constants';
import type { StrictJsonResult } from '../types/incident-ingest.types';

/** The index of the quote that closes the string opened at `start`, or -1. */
function closingQuote(text: string, start: number): number {
  for (let index = start + 1; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === '"') return index;
    if (character === '\\') index += 1;
  }
  return -1;
}

function isKeyAt(text: string, afterString: number): boolean {
  let index = afterString;
  while (JSON_SPACES.has(text.charAt(index))) index += 1;
  return text.charAt(index) === ':';
}

/** Records a key of the innermost object. False for a name that is refused or was already used there. */
function claimKey(seen: Set<string> | undefined, key: string): boolean {
  if (
    seen === undefined ||
    seen.has(key) ||
    key.startsWith(OPERATOR_KEY_PREFIX) ||
    key.includes(NESTED_KEY_SEPARATOR) ||
    FORBIDDEN_JSON_KEYS.has(key)
  ) {
    return false;
  }
  seen.add(key);
  return true;
}

function isStorableText(value: string): boolean {
  return !value.includes(NUL_CHARACTER) && !LONE_SURROGATE.test(value);
}

/** Checks the string that spans `start` to `end`: its characters, and its name when it is a key. */
function isSafeString(
  text: string,
  start: number,
  end: number,
  seen: Set<string> | undefined,
): boolean {
  const value: unknown = JSON.parse(text.slice(start, end + 1));
  return (
    typeof value === 'string' &&
    isStorableText(value) &&
    (!isKeyAt(text, end + 1) || claimKey(seen, value))
  );
}

/**
 * One pass over the text for what `JSON.parse` would hide: depth, duplicate keys (it keeps the last), and refused
 * names. Escaped names are compared decoded. Text that is not JSON may pass here; `JSON.parse` then refuses it.
 */
function isSafeJsonText(text: string): boolean {
  const seenKeys: Array<Set<string>> = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === '"') {
      const end = closingQuote(text, index);
      if (end < 0 || !isSafeString(text, index, end, seenKeys.at(-1))) return false;
      index = end;
    } else if (JSON_OPENERS.has(character)) {
      seenKeys.push(new Set());
      if (seenKeys.length > INCIDENT_JSON_MAX_DEPTH) return false;
    } else if (JSON_CLOSERS.has(character)) {
      seenKeys.pop();
    }
  }
  return true;
}

/** Bytes to a value, or a plain "no": the reason is never returned, because it would quote the body. */
export function parseStrictJson(bytes: Uint8Array): StrictJsonResult {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (!isSafeJsonText(text)) return { ok: false };
    const value: unknown = JSON.parse(text);
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}
