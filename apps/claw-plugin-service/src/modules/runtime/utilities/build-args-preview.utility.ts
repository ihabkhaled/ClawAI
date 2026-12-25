import { createHash } from 'node:crypto';

import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';
import { canonicalJson } from '../../catalog/utilities/compute-manifest-hash.utility';
import {
  ARGS_PREVIEW_MAX,
  ARGS_PREVIEW_MAX_DEPTH,
  ARGS_PREVIEW_MAX_ITEMS,
  ARGS_PREVIEW_STRING_MAX,
  LONG_TOKEN_PATTERN,
  REDACTED,
  SENSITIVE_KEY_PATTERN,
  VISIBLE_IDENTIFIER_ARGS,
} from '../constants/runtime.constants';

/** sha256 of the canonical JSON of the arguments: the audit row's only trace of what was sent. */
export function hashArguments(args: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalJson(args)).digest('hex');
}

function isVisibleIdentifier(key: string, value: unknown): boolean {
  return typeof value === 'string' || typeof value === 'number'
    ? VISIBLE_IDENTIFIER_ARGS.get(key)?.test(String(value)) === true
    : false;
}

function redactValue(key: string, value: unknown, depth: number): unknown {
  if (isVisibleIdentifier(key, value)) return value;
  if (SENSITIVE_KEY_PATTERN.test(key)) return REDACTED;
  if (depth > ARGS_PREVIEW_MAX_DEPTH) return '…';
  if (typeof value === 'string') {
    const scrubbed = value.replaceAll(LONG_TOKEN_PATTERN, REDACTED);
    return scrubbed.length > ARGS_PREVIEW_STRING_MAX
      ? `${scrubbed.slice(0, ARGS_PREVIEW_STRING_MAX)}…`
      : scrubbed;
  }
  if (Array.isArray(value)) {
    const shown = value
      .slice(0, ARGS_PREVIEW_MAX_ITEMS)
      .map((item) => redactValue('', item, depth + 1));
    const left = value.length - shown.length;
    return left > 0 ? [...shown, `… +${String(left)}`] : shown;
  }
  return isPlainRecord(value)
    ? Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, redactValue(name, child, depth + 1)]),
      )
    : value;
}

/**
 * A short, scrubbed view of the arguments for the consent question the user is asked: values under
 * secret-looking keys and long token-like strings are replaced (except the named identifiers in
 * `VISIBLE_IDENTIFIER_ARGS`, shown only when the value has their shape), long strings and lists are cut with a
 * mark that says so, and the whole thing is capped at 512 characters. It IS kept for a while: the consent request row stores it (empty
 * for a zero-retention turn) until the sweep removes the request, and chat-service sends it on the stream, where the
 * bus keeps a replay copy for its replay window. The redaction only knows secret-looking key names and long tokens,
 * so a short password in a plain value passes: treat the preview as data the user typed.
 */
export function buildArgsPreview(args: Record<string, unknown>): string {
  const text = JSON.stringify(redactValue('', args, 0)) ?? '{}';
  return text.length > ARGS_PREVIEW_MAX ? `${text.slice(0, ARGS_PREVIEW_MAX)}…` : text;
}
