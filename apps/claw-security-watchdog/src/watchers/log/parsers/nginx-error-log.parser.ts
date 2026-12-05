import type { ParsedNginxErrorLine } from '../types';

/**
 * Parses nginx's default error log line format:
 *
 *   2026/12/05 13:45:01 [error] 123#0: *456 some message, client: 1.2.3.4, server: ...
 */
const ERROR_LINE_RE =
  /^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}):(\d{2}):(\d{2}) \[(\w+)\] (\d+)#\d+: (.*)$/;

export function parseNginxErrorLine(line: string): ParsedNginxErrorLine | null {
  const match = ERROR_LINE_RE.exec(line);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, level, pid, message] = match;
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined ||
    level === undefined ||
    pid === undefined ||
    message === undefined
  ) {
    return null;
  }

  const time = new Date(
    Date.UTC(
      Number.parseInt(year, 10),
      Number.parseInt(month, 10) - 1,
      Number.parseInt(day, 10),
      Number.parseInt(hour, 10),
      Number.parseInt(minute, 10),
      Number.parseInt(second, 10),
    ),
  );

  return {
    kind: 'nginx-error',
    time: Number.isNaN(time.getTime()) ? null : time,
    level,
    pid: Number.parseInt(pid, 10),
    message,
    raw: line,
  };
}
