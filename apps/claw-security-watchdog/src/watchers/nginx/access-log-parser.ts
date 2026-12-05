import type { ParsedNginxAccessLine } from './types';

/**
 * Parses the `claw_edge` access log format defined in `infra/nginx/nginx.conf`:
 *
 *   $remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent
 *   "$http_referer" "$http_user_agent" crawler=$claw_crawler_claimed verdict=$claw_crawler_verdict
 *
 * This is nginx's "combined" format plus two trailing `key=value` fields (absent on
 * `claw_media`/`claw_oauth` lines, which this parser tolerates by making them optional).
 * See `docs/08-runtime-devops/nginx-reference.md`.
 */
// `(?: crawler=\S* verdict=\S*|)` rather than `(?: crawler=... verdict=...)?`: an optional group
// wrapping its own repeated `\S*` is a nested-repetition ("star height 2") shape that is a real
// catastrophic-backtracking risk in general, so it is avoided here on principle. An alternation
// with an empty branch is logically equivalent to `(...)?` without that nesting.
const ACCESS_LINE_RE =
  /^(\S+) \S+ \S+ \[([^\]]+)\] "([^"]*)" (\d{3}) (\d+) "([^"]*)" "([^"]*)"(?: crawler=\S* verdict=\S*|)/;

const NGINX_MONTHS: Readonly<Record<string, number>> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/** Parses nginx's `$time_local` format: `10/Dec/2026:13:45:01 +0000`. */
export function parseNginxTimeLocal(value: string): Date | null {
  const match = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})$/.exec(value);
  if (!match) return null;
  const [, day, monthName, year, hour, minute, second, tz] = match;
  if (day === undefined || monthName === undefined || year === undefined) return null;
  if (hour === undefined || minute === undefined || second === undefined || tz === undefined)
    return null;
  // `monthName` is captured by `/^(\d{2})\/(\w{3})\/.../` above — exactly 3 characters — so it
  // can never equal `__proto__`/`constructor`/any other prototype property name (all longer than
  // 3 chars); `NGINX_MONTHS` is also a closed Jan-Dec lookup, read-only here.
  // eslint-disable-next-line security/detect-object-injection
  const month = NGINX_MONTHS[monthName];
  if (month === undefined) return null;
  const tzSign = tz.startsWith('-') ? -1 : 1;
  const tzHours = Number.parseInt(tz.slice(1, 3), 10);
  const tzMinutes = Number.parseInt(tz.slice(3, 5), 10);
  const tzOffsetMs = tzSign * (tzHours * 60 + tzMinutes) * 60_000;
  const utcMs = Date.UTC(
    Number.parseInt(year, 10),
    month,
    Number.parseInt(day, 10),
    Number.parseInt(hour, 10),
    Number.parseInt(minute, 10),
    Number.parseInt(second, 10),
  );
  return new Date(utcMs - tzOffsetMs);
}

/** Parses one nginx access-log line. Returns `null` for a line that does not match the format. */
export function parseNginxAccessLine(line: string): ParsedNginxAccessLine | null {
  const match = ACCESS_LINE_RE.exec(line);
  if (!match) return null;
  const [, remoteAddr, timeLocal, request, status, bytesSent, referer, userAgent] = match;
  if (remoteAddr === undefined || timeLocal === undefined || request === undefined) return null;
  if (
    status === undefined ||
    bytesSent === undefined ||
    referer === undefined ||
    userAgent === undefined
  ) {
    return null;
  }

  const requestParts = request.split(' ');
  const method = requestParts[0] ?? '';
  const path = requestParts[1] ?? '';
  const protocol = requestParts[2] ?? '';

  return {
    time: parseNginxTimeLocal(timeLocal),
    remoteAddr,
    method,
    path,
    protocol,
    status: Number.parseInt(status, 10),
    bytesSent: Number.parseInt(bytesSent, 10),
    referer,
    userAgent,
    raw: line,
  };
}
