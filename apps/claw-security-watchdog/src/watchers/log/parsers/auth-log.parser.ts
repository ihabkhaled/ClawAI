import type { OsAccountAction, ParsedOsAuthLine } from '../types';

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

// Ubuntu 24.04+ (rsyslog RSYSLOG_FileFormat) writes an ISO-8601 timestamp instead of the classic one.
const ISO_PREFIX_RE = /^(\d{4}-\d{2}-\d{2}T\S+) (\S+) (\w+)\[?\d*\]?: (.*)$/;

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

// invariant(unit): one day in milliseconds
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** The latest year that does not put the line in the future, so a `Dec 31` line read on 1 January stays in the old year. */
function parseSyslogTimestamp(value: string, now: Date): Date | null {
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
  const inYear = (year: number): Date =>
    new Date(
      Date.UTC(
        year,
        month,
        Number.parseInt(day, 10),
        Number.parseInt(hour, 10),
        Number.parseInt(minute, 10),
        Number.parseInt(second, 10),
      ),
    );
  // A day of slack: the host may write local time ahead of UTC.
  const latest = now.getTime() + MS_PER_DAY;
  const year = now.getUTCFullYear();
  return [inYear(year + 1), inYear(year)].find((at) => at.getTime() <= latest) ?? inYear(year - 1);
}

const FAILED_PASSWORD_RE = /^Failed password for (?:invalid user )?(\S+) from (\S+) port \d+/;
const ACCEPTED_RE = /^Accepted (\S+) for (\S+) from (\S+) port \d+/;
// Non-greedy: the FIRST `COMMAND=` starts the command. A later one can only be text the user typed.
const SUDO_COMMAND_RE = /^\s*(\S+)\s*:.*?;\s*COMMAND=(.*)$/;
const SUDO_RUN_AS_RE = /;\s*USER=(\S+)/;
const SUDO_RUN_AS_ALL_RE = /;\s*USER=/g;
const SUDO_INCORRECT_RE = /^\s*(\S+)\s*:\s*(\d+) incorrect password attempts?\b/;
const SUDO_NOT_IN_SUDOERS_RE = /^\s*(\S+)\s*:\s*user NOT in sudoers\b/;
const SUDO_PAM_FAILURE_RE = /^pam_unix\(sudo:auth\): authentication failure;.*\buser=(\S+)/;
const SESSION_OPENED_RE =
  /^pam_unix\(\w+(?:-l)?:session\): session opened for user (\w+)\S* by (\S+?)\(uid=\d+\)/;
const SU_SUCCESS_RE = /^(?:Successful su for (\S+) by (\S+)|\(to (\S+)\) (\S+) on \S+)/;
const CRONTAB_RE = /^\(([^)]+)\) (BEGIN EDIT|REPLACE|DELETE)\b/;

/** Programs that change accounts, groups or passwords. */
const ACCOUNT_PROGRAMS: ReadonlySet<string> = new Set([
  'useradd',
  'adduser',
  'usermod',
  'userdel',
  'deluser',
  'groupadd',
  'groupmod',
  'groupdel',
  'gpasswd',
  'passwd',
  'chpasswd',
  'chsh',
]);

const MAX_FIELD_LENGTH = 64;
const MAX_COMMAND_LENGTH = 128;

/** Strips control characters (log-injection, terminal escapes) and caps the length of a value that reaches an event. */
export function defang(value: string, maxLength: number = MAX_FIELD_LENGTH): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '?').slice(0, maxLength);
}

/** Extracts the `(user, sourceIp)` pair from a 2-capture-group auth regex match, or null if either is missing. */
function extractUserAndSource(
  match: RegExpExecArray | null,
): { user: string; sourceIp: string } | null {
  if (!match) return null;
  const [, user, sourceIp] = match;
  if (user === undefined || sourceIp === undefined) return null;
  return { user, sourceIp };
}

function accountChange(
  programName: string,
  message: string,
): { action: OsAccountAction; target: string } | null {
  const pick = (
    re: RegExp,
    action: OsAccountAction,
  ): { action: OsAccountAction; target: string } | null => {
    const target = re.exec(message)?.[1];
    return target === undefined ? null : { action, target: defang(target) };
  };
  switch (programName) {
    case 'useradd':
    case 'adduser':
      return (
        pick(/^new user: name=([^,\s]+)/, 'new-user') ??
        pick(/^new group: name=([^,\s]+)/, 'new-group') ??
        pick(/^add '([^']+)' to (?:shadow )?group/, 'user-modified')
      );
    case 'usermod':
      return (
        pick(/^(?:change|lock|unlock) user '([^']+)'/, 'user-modified') ??
        pick(/^(?:add|delete) '([^']+)' (?:to|from) /, 'user-modified') ??
        pick(/^change user name '([^']+)'/, 'user-modified')
      );
    case 'gpasswd':
      return pick(/^user (\S+) (?:added|removed)\b/, 'user-modified');
    case 'userdel':
    case 'deluser':
      return (
        pick(/^delete user '([^']+)'/, 'user-deleted') ??
        pick(/^removed group '([^']+)'/, 'group-modified')
      );
    case 'groupadd':
      return pick(/^(?:new group|group added to \S+): name=([^,\s]+)/, 'new-group');
    case 'groupmod':
    case 'groupdel':
      return pick(/(?:name=|group ')([^,\s']+)/, 'group-modified');
    case 'passwd':
    case 'chpasswd':
      return (
        pick(/password changed for (\S+)/, 'password-changed') ??
        pick(/^password for '([^']+)' changed/, 'password-changed')
      );
    case 'chsh':
      return pick(/^changed user '([^']+)' shell/, 'shell-changed');
    default:
      return null;
  }
}

type Base = Omit<ParsedOsAuthLine, 'program' | 'event' | 'user' | 'sourceIp'>;

function other(base: Base, program: ParsedOsAuthLine['program']): ParsedOsAuthLine {
  return { ...base, program, event: 'other', user: null, sourceIp: null };
}

function parseSshd(base: Base, message: string): ParsedOsAuthLine {
  const failed = extractUserAndSource(FAILED_PASSWORD_RE.exec(message));
  if (failed) {
    return {
      ...base,
      program: 'sshd',
      event: 'auth-failure',
      user: failed.user,
      sourceIp: failed.sourceIp,
    };
  }
  const accepted = ACCEPTED_RE.exec(message);
  const [, method, user, sourceIp] = accepted ?? [];
  if (method !== undefined && user !== undefined && sourceIp !== undefined) {
    return {
      ...base,
      program: 'sshd',
      event: 'auth-success',
      user,
      sourceIp,
      authMethod: defang(method, 32),
    };
  }
  return other(base, 'sshd');
}

/**
 * Fields of a sudo command line. The TTY, PWD and command arguments are typed by the user, so a line may
 * carry a forged `; USER=` or `COMMAND=` of its own. Such a line is flagged `ambiguous` (the detector
 * alerts on it), and `/etc/sudoers` is looked for in the whole line, so forged text can only add alerts.
 */
/** First token of every `COMMAND=` field in the line (capped), so a forged field cannot hide the real command.
 */
function allCommandTokens(message: string): string[] {
  return message
    .split('COMMAND=')
    .slice(1, 9)
    .map((part) => defang(part.trim().split(/\s+/)[0] ?? '', MAX_COMMAND_LENGTH))
    .filter((token) => token !== '');
}

function sudoCommandFields(base: Base, match: RegExpExecArray, message: string): ParsedOsAuthLine {
  const args = match[2] ?? '';
  const firstToken = args.trim().split(/\s+/)[0] ?? '';
  const ambiguous =
    message.split('COMMAND=').length > 2 || (message.match(SUDO_RUN_AS_ALL_RE) ?? []).length > 1;
  return {
    ...base,
    program: 'sudo',
    event: 'sudo-command',
    user: defang(match[1] ?? ''),
    sourceIp: null,
    runAs: defang(SUDO_RUN_AS_RE.exec(message)?.[1] ?? '') || null,
    command: defang(firstToken, MAX_COMMAND_LENGTH) || null,
    touchesSudoers: message.includes('/etc/sudoers'),
    changesEnvironment: /[;:]\s*(?:ENV|CHROOT)=/.test(message),
    ambiguous,
    allCommands: ambiguous ? allCommandTokens(message) : undefined,
  };
}

function parseSudo(base: Base, message: string): ParsedOsAuthLine {
  const incorrect = SUDO_INCORRECT_RE.exec(message);
  if (incorrect?.[1] !== undefined) {
    return {
      ...base,
      program: 'sudo',
      event: 'sudo-failure',
      user: defang(incorrect[1]),
      sourceIp: null,
      failureCount: Math.min(Number.parseInt(incorrect[2] ?? '1', 10) || 1, 20),
    };
  }
  const notInSudoers = SUDO_NOT_IN_SUDOERS_RE.exec(message);
  if (notInSudoers?.[1] !== undefined) {
    return {
      ...base,
      program: 'sudo',
      event: 'sudo-failure',
      user: defang(notInSudoers[1]),
      sourceIp: null,
      failureCount: 100,
    };
  }
  const pamFailure = SUDO_PAM_FAILURE_RE.exec(message);
  if (pamFailure?.[1] !== undefined) {
    return {
      ...base,
      program: 'sudo',
      event: 'sudo-failure',
      user: defang(pamFailure[1]),
      sourceIp: null,
      failureCount: 1,
    };
  }
  const command = SUDO_COMMAND_RE.exec(message);
  if (command) return sudoCommandFields(base, command, message);
  return parseSessionOrOther(base, message, 'sudo');
}

function parseSessionOrOther(
  base: Base,
  message: string,
  program: 'sudo' | 'su',
): ParsedOsAuthLine {
  const session = SESSION_OPENED_RE.exec(message);
  const target = session?.[1];
  const invoker = session?.[2];
  if (target === 'root' && invoker !== undefined && !invoker.startsWith('(')) {
    return {
      ...base,
      program,
      event: 'root-session',
      user: defang(invoker),
      sourceIp: null,
      target: 'root',
    };
  }
  return other(base, program);
}

function parseSu(base: Base, message: string): ParsedOsAuthLine {
  const success = SU_SUCCESS_RE.exec(message);
  if (success) {
    const target = success[1] ?? success[3];
    const invoker = success[2] ?? success[4];
    if (target === 'root' && invoker !== undefined) {
      return {
        ...base,
        program: 'su',
        event: 'su-root',
        user: defang(invoker),
        sourceIp: null,
        target: 'root',
      };
    }
    return other(base, 'su');
  }
  return parseSessionOrOther(base, message, 'su');
}

function parseCrontab(base: Base, message: string): ParsedOsAuthLine {
  const match = CRONTAB_RE.exec(message);
  if (match?.[1] === undefined) return other(base, 'crontab');
  return {
    ...base,
    program: 'crontab',
    event: 'cron-edit',
    user: defang(match[1]),
    sourceIp: null,
    target: defang(match[2] ?? ''),
  };
}

export function parseOsAuthLine(line: string, now: Date = new Date()): ParsedOsAuthLine | null {
  let timeValue: Date | null;
  let host: string | undefined;
  let programName: string | undefined;
  let message: string | undefined;
  const prefixMatch = SYSLOG_PREFIX_RE.exec(line);
  if (prefixMatch) {
    const [, timestamp, h, p, m] = prefixMatch;
    host = h;
    programName = p;
    message = m;
    timeValue = timestamp === undefined ? null : parseSyslogTimestamp(timestamp, now);
    if (timestamp === undefined) return null;
  } else {
    const isoMatch = ISO_PREFIX_RE.exec(line);
    if (!isoMatch) return null;
    const [, timestamp, h, p, m] = isoMatch;
    host = h;
    programName = p;
    message = m;
    const parsedDate = new Date(timestamp ?? '');
    timeValue = Number.isNaN(parsedDate.getTime()) ? null : parsedDate;
  }
  if (host === undefined || programName === undefined || message === undefined) return null;

  const base: Base = {
    kind: 'os-auth',
    time: timeValue,
    programName: defang(programName),
    host,
    message,
    raw: line,
  };

  if (programName === 'sshd') return parseSshd(base, message);
  if (programName === 'sudo') return parseSudo(base, message);
  if (programName === 'su') return parseSu(base, message);
  if (programName === 'crontab') return parseCrontab(base, message);
  if (ACCOUNT_PROGRAMS.has(programName)) {
    const change = accountChange(programName, message);
    if (change) {
      return {
        ...base,
        program: 'account',
        event: 'account-change',
        user: null,
        sourceIp: null,
        accountAction: change.action,
        target: change.target,
      };
    }
    return other(base, 'account');
  }
  return other(base, 'unknown');
}
