import { type FileOp, FileOpType } from '@claw/shared-types';
import {
  FILE_ANSWER_MAX_DEPTH,
  FILE_ANSWER_NAME_DEPTH,
  fileIntentAnswerSchema,
  TABLE_FILE_NAME,
  WATERMARK_WORDS,
} from '../constants/file-intent-answer.constants';
import type { FileManifest, ModelFileAnswer } from '../types/file-understanding.types';
import { normalizeFileText } from './file-normalize.utility';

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

function columnsOf(op: FileOp): number[] {
  if (op.type === FileOpType.SORT || op.type === FileOpType.FILTER) return [op.column];
  if (op.type === FileOpType.COLUMNS) return op.keep;
  return op.type === FileOpType.DEDUPE ? (op.columns ?? []) : [];
}

/**
 * The model sees no table, so a column number the user did not write is a guess: "only people over 30"
 * filtered the city. Such work is left to chat, which plans it with the table open.
 */
export function withoutGuessedColumns(answer: ModelFileAnswer, message: string): ModelFileAnswer {
  const written = (normalizeFileText(message).match(/\d+/gu) ?? []).map(Number);
  const isWritten = (op: FileOp): boolean => {
    const left = [...written];
    // The 30 of "over 30" is the value, not a column.
    const value = op.type === FileOpType.FILTER ? left.indexOf(Number(op.value)) : -1;
    if (value !== -1) left.splice(value, 1);
    return columnsOf(op).every((column) => left.includes(column));
  };
  const ops = answer.ops.filter(isWritten);
  return ops.length === answer.ops.length ? answer : { ...answer, ops, changesWords: true };
}

/**
 * "Add water 90" to a sheet of costs was read as a watermark. A table takes none, so without a word for
 * one the request is about what the table says.
 */
export function withoutGuessedWatermark(
  answer: ModelFileAnswer,
  message: string,
  { items }: FileManifest,
): ModelFileAnswer {
  const ops = answer.ops.filter(({ type }) => type !== FileOpType.WATERMARK);
  const isTable = items.some(
    ({ handle, name }) => answer.sources.includes(handle) && TABLE_FILE_NAME.test(name),
  );
  const isGuess = ops.length < answer.ops.length && isTable && !WATERMARK_WORDS.test(message);
  return isGuess ? { ...answer, ops, changesWords: true, ambiguity: null, refusal: null } : answer;
}

/** Which parts of a file answer cannot be read, for the log: places and codes, never what was said. */
export function unreadableParts(file: unknown): string | null {
  const parsed = fileIntentAnswerSchema.safeParse(withoutNulls(file));
  return file === undefined || parsed.success
    ? null
    : parsed.error.issues
        .slice(0, 5)
        .map(({ path, code }) => `${path.map(String).join('.') || 'file'}:${code}`)
        .join(' ');
}
