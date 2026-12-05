/**
 * Redaction helpers for the Redis/Mongo watcher.
 *
 * Rule: by default we keep command/operation *shape* only — the command
 * name, the first couple of args (which are almost always key names or
 * subcommands, not user data), and counts. Everything past the shape
 * preview is dropped, never logged, never put on a `WatchdogEvent`.
 */

const DEFAULT_SHAPE_ARG_COUNT = 1;
const MAX_ARG_PREVIEW_LENGTH = 128;

export interface RedactedCommandShape {
  command: string;
  argCount: number;
  /** Truncated preview of the first `shapeArgCount` args only (key names/subcommands). */
  argShape: string[];
  valuesRedacted: boolean;
}

function truncate(value: string, max = MAX_ARG_PREVIEW_LENGTH): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}…<truncated>`;
}

/**
 * Reduces a raw Redis command + args to shape-only metadata. Use this at the
 * boundary where raw commands are observed (the real MONITOR-stream driver),
 * before any sample ever reaches watcher logic or an emitted event.
 */
export function redactRedisCommand(
  command: string,
  args: readonly string[],
  shapeArgCount: number = DEFAULT_SHAPE_ARG_COUNT,
): RedactedCommandShape {
  const argShape = args.slice(0, shapeArgCount).map((arg) => truncate(String(arg)));
  return {
    command: command.toUpperCase(),
    argCount: args.length,
    argShape,
    valuesRedacted: args.length > shapeArgCount,
  };
}

/**
 * Reduces a raw Mongo operation to shape-only metadata: namespace and a
 * document count, never the documents or query predicates themselves.
 */
export function redactMongoOperation(input: {
  db: string;
  collection: string;
  opType: 'read' | 'write';
  documentCount: number;
}): { namespace: string; opType: 'read' | 'write'; documentCount: number } {
  return {
    namespace: `${input.db}.${input.collection}`,
    opType: input.opType,
    documentCount: input.documentCount,
  };
}
