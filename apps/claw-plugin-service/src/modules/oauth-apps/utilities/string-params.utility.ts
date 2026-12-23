import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';

/** The stored authorize parameters as a plain string map; anything that is not a string is dropped. */
export function toStringParams(value: unknown): Record<string, string> {
  if (!isPlainRecord(value)) return {};
  const strings = Object.entries(value).filter(
    (pair): pair is [string, string] => typeof pair[1] === 'string',
  );
  return Object.fromEntries(strings);
}
