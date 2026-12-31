import type { MessageCondition } from '../types/message-condition.types';

/**
 * Message rows whose `metadata` holds the JSON string `value` at `path`. A number or boolean at that path,
 * or no such key, does not match.
 */
export function metadataTextIs(path: readonly string[], value: string): MessageCondition {
  const keys = `{${path.join(',')}}`;
  return (message, { fns }) =>
    fns.raw`${message.metadata} #> ${keys}::text::text[] = to_jsonb(${value}::text)`.returns(
      'pg/bool@1',
    );
}
