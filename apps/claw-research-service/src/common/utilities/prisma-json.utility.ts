import type { ResearchJob } from '../../generated/prisma';

type InputJson = ResearchJob['planState'];

/**
 * Cast a JSON-serializable value to the type a Json column takes.
 *
 * Centralises the type cast in one place so the rest of the code base does
 * not need `as unknown as ...` (banned by the `no-restricted-syntax` lint
 * rule). Callers must guarantee the value is a plain JSON-serialisable
 * structure (no Date, BigInt, Map, class instance).
 */
export function toInputJson<T>(value: T): InputJson {
  return value as InputJson;
}
