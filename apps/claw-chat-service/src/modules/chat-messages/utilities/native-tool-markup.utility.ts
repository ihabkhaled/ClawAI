// GLM writes parts of a native call in its own `<arg_key>k</arg_key><arg_value>v</arg_value>`
// template instead of JSON (live 2026-12-24). The pairs are read back here; the
// admitted-catalog check that follows still decides whether the call is allowed.

import {
  CALL_CLOSE,
  KEY_CLOSE,
  KEY_OPEN,
  OPERATION,
  VALUE_CLOSE,
  VALUE_OPEN,
} from '../constants/native-tool-markup.constants';
import type { NativeMarkupPairs } from '../types/native-tool-markup.types';

/**
 * The pairs after the first `<arg_key>`, or null when any of them is unreadable.
 * A value left open counts only when it is a complete JSON object: half a string
 * is never guessed.
 */
function readPairs(text: string): NativeMarkupPairs | null {
  const trimmed = text.trim();
  const body = trimmed.endsWith(CALL_CLOSE) ? trimmed.slice(0, -CALL_CLOSE.length) : trimmed;
  const pairs: [string, unknown][] = [];
  for (const part of body.split(KEY_OPEN).slice(1)) {
    const keyEnd = part.indexOf(KEY_CLOSE);
    if (keyEnd === -1) return null;
    const rest = part.slice(keyEnd + KEY_CLOSE.length).trim();
    if (!rest.startsWith(VALUE_OPEN)) return null;
    const value = rest.slice(VALUE_OPEN.length).trim();
    const closed = value.endsWith(VALUE_CLOSE);
    const raw = closed ? value.slice(0, -VALUE_CLOSE.length).trim() : value;
    const parsed = readJson(raw);
    if (!closed && (typeof parsed !== 'object' || parsed === null)) return null;
    pairs.push([part.slice(0, keyEnd).trim(), parsed ?? raw]);
  }
  return Object.fromEntries(pairs);
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** A tool name that carries the pairs itself. Unreadable markup is left as it was, to be refused. */
export function splitCallName(nativeName: string): {
  nativeName: string;
  pairs: NativeMarkupPairs;
} {
  const at = nativeName.indexOf(KEY_OPEN);
  const pairs = at === -1 ? null : readPairs(nativeName.slice(at));
  return pairs === null
    ? { nativeName, pairs: {} }
    : { nativeName: nativeName.slice(0, at).trim(), pairs };
}

/** An `operation` that carries the rest of the call. Only this field: a file body may quote the markup. */
export function repairArgMarkup(payload: NativeMarkupPairs): NativeMarkupPairs {
  const { [OPERATION]: operation } = payload;
  if (typeof operation !== 'string') return payload;
  const at = operation.indexOf(KEY_OPEN);
  const pairs = at === -1 ? null : readPairs(operation.slice(at));
  return pairs === null
    ? payload
    : { ...payload, ...pairs, [OPERATION]: operation.slice(0, at).trim() };
}
