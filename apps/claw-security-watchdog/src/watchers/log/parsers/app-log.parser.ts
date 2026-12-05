import type { ParsedAppLogLine } from '../types';

const PINO_LEVEL_TO_NAME = new Map<number, ParsedAppLogLine['level']>([
  [10, 'trace'],
  [20, 'debug'],
  [30, 'info'],
  [40, 'warn'],
  [50, 'error'],
  [60, 'fatal'],
]);

function isAppLogLevelName(value: string): value is ParsedAppLogLine['level'] {
  return (
    value === 'trace' ||
    value === 'debug' ||
    value === 'info' ||
    value === 'warn' ||
    value === 'error' ||
    value === 'fatal'
  );
}

function resolveLevel(levelValue: unknown): ParsedAppLogLine['level'] {
  if (typeof levelValue === 'number') {
    return PINO_LEVEL_TO_NAME.get(levelValue) ?? 'unknown';
  }
  if (typeof levelValue === 'string' && isAppLogLevelName(levelValue)) {
    return levelValue;
  }
  return 'unknown';
}

function resolveTime(timeValue: unknown): Date | null {
  if (typeof timeValue !== 'number' && typeof timeValue !== 'string') return null;
  const time = new Date(timeValue);
  return Number.isNaN(time.getTime()) ? null : time;
}

/**
 * Parses one line of this monorepo's application log output: pino (via
 * nestjs-pino, see `apps/claw-chat-service/package.json`), one JSON object
 * per line, numeric `level`, epoch-ms `time`, `msg`, and request `context`.
 * Returns null for a line that is not JSON (nginx/auth lines, stray stdout).
 */
export function parseAppLogLine(line: string): ParsedAppLogLine | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('{')) return null;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return null;
  }

  return {
    kind: 'app',
    time: resolveTime(parsed.time),
    level: resolveLevel(parsed.level),
    msg: typeof parsed.msg === 'string' ? parsed.msg : '',
    context: typeof parsed.context === 'string' ? parsed.context : undefined,
    raw: parsed,
  };
}
