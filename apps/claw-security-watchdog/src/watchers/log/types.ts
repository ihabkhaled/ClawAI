import type { AttackOutcome } from '../../outcome/attack-outcome.constants';

/** Which log stream a raw line came from. Each has its own parser. */
export type LogLineSource = 'app' | 'nginx-access' | 'nginx-error' | 'os-auth';

/** A raw line read off disk, tagged with where it came from and which file. */
export interface RawLogLine {
  source: LogLineSource;
  filePath: string;
  line: string;
  /** Line sequence number within the file, 1-based, used for ordering/tamper checks. */
  seq: number;
}

/** Fields the app logger (pino, JSON lines) emits per request/log call. */
export interface ParsedAppLogLine {
  kind: 'app';
  time: Date | null;
  level: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | 'unknown';
  msg: string;
  context?: string;
  raw: Record<string, unknown>;
}

/** Who answered a request: the access log fields written since format v2. Text is '' when the log said `-`. */
export interface EdgeLogFields {
  requestId: string;
  /** Seconds. */
  requestTime: number | null;
  /** nginx's `$upstream_status`, may list several (`502, 200`). '' when no upstream was asked. */
  upstreamStatus: string;
  upstreamAddr: string;
  /** The Host the client asked for, so it is request text like any other. */
  host: string;
  requestLength: number | null;
  /** true when nginx's scanner-probe map matched. null when unreadable. */
  scannerProbe: boolean | null;
  limitReqStatus: string;
}

/** Fields parsed out of an nginx `claw_edge`/`combined`-style access log line. */
export interface ParsedNginxAccessLine {
  kind: 'nginx-access';
  time: Date | null;
  remoteAddr: string;
  method: string;
  path: string;
  protocol: string;
  /** 0 when the line carried no readable status. */
  status: number;
  /** -1 when the line carried no readable size. */
  bytesSent: number;
  referer: string;
  userAgent: string;
  crawlerClaimed: string;
  crawlerVerdict: string;
  /** Absent on a line written in the old format (rotated files hold both). */
  edge?: EdgeLogFields;
  raw: string;
}

/** Fields parsed out of an nginx error log line. */
export interface ParsedNginxErrorLine {
  kind: 'nginx-error';
  time: Date | null;
  level: string;
  pid: number | null;
  message: string;
  raw: string;
}

/** What an OS auth line means to the host-auth detectors. */
export type OsAuthEvent =
  | 'auth-failure'
  | 'auth-success'
  | 'sudo-command'
  | 'sudo-failure'
  | 'root-session'
  | 'su-root'
  | 'account-change'
  | 'cron-edit'
  | 'other';

/** The kind of account/group/password change an account tool logged. */
export type OsAccountAction =
  | 'new-user'
  | 'new-group'
  | 'user-modified'
  | 'group-modified'
  | 'user-deleted'
  | 'password-changed'
  | 'shell-changed';

/** Fields parsed out of an OS auth log line (sshd / sudo / su / account tools / cron via syslog format). */
export interface ParsedOsAuthLine {
  kind: 'os-auth';
  time: Date | null;
  program: 'sshd' | 'sudo' | 'su' | 'account' | 'crontab' | 'unknown';
  /** The program name exactly as logged (sanitized), e.g. 'useradd'. */
  programName: string;
  host: string;
  event: OsAuthEvent;
  user: string | null;
  sourceIp: string | null;
  message: string;
  raw: string;
  /** sshd: login method (password, publickey, ...). */
  authMethod?: string;
  /** sudo: the account the command ran as (`USER=`). */
  runAs?: string | null;
  /** sudo: ONLY the first token of the command (never its arguments), sanitized. */
  command?: string | null;
  /** sudo: whether the command line mentioned /etc/sudoers (arguments themselves are never kept). */
  touchesSudoers?: boolean;
  /** sudo: the line sets `ENV=` or `CHROOT=`, so the program named may not be what really ran. */
  changesEnvironment?: boolean;
  /** sudo: the line carries more than one `COMMAND=` or `; USER=` field, so a part of it may be forged. */
  ambiguous?: boolean;
  /** sudo, only when ambiguous: the first token of every `COMMAND=` field. */
  allCommands?: string[];
  /** sudo-failure: how many failed attempts the line reports. */
  failureCount?: number;
  /** account-change: what changed and which account/group it concerns. */
  accountAction?: OsAccountAction;
  target?: string | null;
}

export type ParsedLogLine =
  ParsedAppLogLine | ParsedNginxAccessLine | ParsedNginxErrorLine | ParsedOsAuthLine;

/** A single finding a detector produced for one or more parsed lines. */
export interface DetectorFinding {
  /** 'suspicious' for one signal, 'confirmed-threat' only for a multi-signal match. */
  severity: 'suspicious' | 'confirmed-threat';
  /** Short identifier for the kind of anomaly, e.g. 'auth-failure-burst'. */
  kind: string;
  /** Source identity the finding is about (IP, file path, program name, ...). */
  source: string;
  summary: string;
  evidence: unknown;
  /** Findings about one HTTP request: what the server answered. */
  outcome?: AttackOutcome;
}
