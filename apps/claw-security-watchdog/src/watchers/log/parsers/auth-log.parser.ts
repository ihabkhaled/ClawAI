import type { ParsedOsAuthLine } from '../types';

/**
 * Parses an OS auth log line in the standard syslog shape used by
 * Debian/Ubuntu `/var/log/auth.log` (and RHEL `/var/log/secure`):
 *
 *   Dec  5 13:45:01 host sshd[1234]: Failed password for root from 1.2.3.4 port 51515 ssh2
 *   Dec  5 13:45:01 host sshd[1234]: Accepted password for deploy from 10.0.0.5 port 22 ssh2
 *   Dec  5 13:45:01 host sudo:    ihab : TTY=pts/0 ; PWD=/root ; USER=root ; COMMAND=/bin/ls
 */
// `\[?\d*\]?` rather than `(?:\[\d+\])?`: an optional group wrapping its own repeated `\d+` is a
// nested-repetition ("star height 2") shape that is a real catastrophic-backtracking risk in
// general, so it is avoided here on principle even though this particular case is bounded. Three
// sibling, non-nested quantifiers match the same optional "[pid]" shape.
const SYSLOG_PREFIX_RE = /^(\w{3}\s+\d{1,2} \d{2}:\d{2}:\d{2}) (\S+) (\w+)\[?\d*\]?: (.*)$/;

const MONTHS: Record<string, number> = {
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

function parseSyslogTimestamp(value: string, referenceYear: number): Date | null {
  const match = /^(\w{3})\s+(\d{1,2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, monthName, day, hour, minute, second] = match;
  if (
    monthName === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  ) {
    return null;
  }
  // `monthName` is captured by `/^(\w{3})\s+.../` above — exactly 3 characters — so it can never
  // equal `__proto__`/`constructor`/any other prototype property name (all longer than 3 chars);
  // `MONTHS` is also a closed Jan-Dec lookup, read-only here.
  // eslint-disable-next-line security/detect-object-injection
  const month = MONTHS[monthName];
  if (month === undefined) return null;
  return new Date(
    Date.UTC(
      referenceYear,
      month,
      Number.parseInt(day, 10),
      Number.parseInt(hour, 10),
      Number.parseInt(minute, 10),
      Number.parseInt(second, 10),
    ),
  );
}

const FAILED_PASSWORD_RE = /^Failed password for (?:invalid user )?(\S+) from (\S+) port \d+/;
const ACCEPTED_PASSWORD_RE = /^Accepted (?:password|publickey) for (\S+) from (\S+) port \d+/;
const SUDO_COMMAND_RE = /^\s*(\S+)\s*:.*COMMAND=(.*)$/;

/** Extracts the `(user, sourceIp)` pair from a 2-capture-group auth regex match, or null if either is missing. */
function extractUserAndSource(
  match: RegExpExecArray | null,
): { user: string; sourceIp: string } | null {
  if (!match) return null;
  const [, user, sourceIp] = match;
  if (user === undefined || sourceIp === undefined) return null;
  return { user, sourceIp };
}

export function parseOsAuthLine(line: string, now: Date = new Date()): ParsedOsAuthLine | null {
  const prefixMatch = SYSLOG_PREFIX_RE.exec(line);
  if (!prefixMatch) return null;
  const [, timestamp, host, program, message] = prefixMatch;
  if (
    timestamp === undefined ||
    host === undefined ||
    program === undefined ||
    message === undefined
  ) {
    return null;
  }
  const time = parseSyslogTimestamp(timestamp, now.getUTCFullYear());

  if (program === 'sshd') {
    const failed = extractUserAndSource(FAILED_PASSWORD_RE.exec(message));
    if (failed) {
      return {
        kind: 'os-auth',
        time,
        program: 'sshd',
        host,
        event: 'auth-failure',
        user: failed.user,
        sourceIp: failed.sourceIp,
        message,
        raw: line,
      };
    }
    const accepted = extractUserAndSource(ACCEPTED_PASSWORD_RE.exec(message));
    if (accepted) {
      return {
        kind: 'os-auth',
        time,
        program: 'sshd',
        host,
        event: 'auth-success',
        user: accepted.user,
        sourceIp: accepted.sourceIp,
        message,
        raw: line,
      };
    }
    return {
      kind: 'os-auth',
      time,
      program: 'sshd',
      host,
      event: 'other',
      user: null,
      sourceIp: null,
      message,
      raw: line,
    };
  }

  if (program === 'sudo') {
    const sudoMatch = SUDO_COMMAND_RE.exec(message);
    const sudoUser = sudoMatch?.[1];
    return {
      kind: 'os-auth',
      time,
      program: 'sudo',
      host,
      event: sudoUser !== undefined ? 'sudo-command' : 'other',
      user: sudoUser ?? null,
      sourceIp: null,
      message,
      raw: line,
    };
  }

  return {
    kind: 'os-auth',
    time,
    program: 'unknown',
    host,
    event: 'other',
    user: null,
    sourceIp: null,
    message,
    raw: line,
  };
}
