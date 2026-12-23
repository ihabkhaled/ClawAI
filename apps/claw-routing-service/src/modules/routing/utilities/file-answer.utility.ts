import {
  FILE_ANSWER_MAX_DEPTH,
  FILE_ANSWER_NAME_DEPTH,
} from '../constants/file-intent-answer.constants';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Models write `null` for "not given". Left out here, at every level, so an optional value never costs
 * the request. A required value that is missing still fails the schema.
 */
export function withoutNulls(value: unknown, depth = 0): unknown {
  if (value === null) return undefined;
  if (depth >= FILE_ANSWER_MAX_DEPTH) return value;
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) =>
      item === null && depth <= FILE_ANSWER_NAME_DEPTH ? [] : [withoutNulls(item, depth + 1)],
    );
  }
  if (!isRecord(value)) return value;
  const kept = Object.entries(value).flatMap(([key, item]): [string, unknown][] =>
    item === null ? [] : [[key, withoutNulls(item, depth + 1)]],
  );
  return Object.fromEntries(kept);
}
