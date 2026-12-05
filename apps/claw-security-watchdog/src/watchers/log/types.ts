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

/** Fields parsed out of an nginx `claw_edge`/`combined`-style access log line. */
export interface ParsedNginxAccessLine {
  kind: 'nginx-access';
  time: Date | null;
  remoteAddr: string;
  method: string;
  path: string;
  protocol: string;
  status: number;
  bytesSent: number;
  referer: string;
  userAgent: string;
  crawlerClaimed: string;
  crawlerVerdict: string;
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

/** Fields parsed out of an OS auth log line (sshd / sudo via syslog format). */
export interface ParsedOsAuthLine {
  kind: 'os-auth';
  time: Date | null;
  program: 'sshd' | 'sudo' | 'unknown';
  host: string;
  /** 'auth-failure' | 'auth-success' | 'sudo-command' | 'other' */
  event: 'auth-failure' | 'auth-success' | 'sudo-command' | 'other';
  user: string | null;
  sourceIp: string | null;
  message: string;
  raw: string;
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
}
