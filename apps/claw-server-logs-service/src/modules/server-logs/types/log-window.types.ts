export interface LogWindowFilters {
  from: Date;
  to: Date;
  services: string[];
  requestId?: string;
}

/** A row as the database hands it back; `at` is the line's own time when known. */
export interface StoredWindowRow {
  at: Date;
  serviceName: string;
  level: string;
  /** Read for known codes and statement shapes only; never returned. */
  message: string;
  statusCode?: number | null;
  method?: string | null;
  route?: string | null;
  requestId?: string | null;
  userId?: string | null;
  username?: unknown;
  email?: unknown;
  ip?: unknown;
  errorCode?: string | null;
}

/** Unchecked values read from one nginx access line. */
export interface NginxAccessFields {
  ip?: string;
  method?: string;
  route?: string;
  statusCode?: number;
  requestId?: string;
}

export interface LogStatementShape {
  verb: string;
  tables: string[];
}

export interface LogWindowRow {
  time: string;
  service: string;
  level: string;
  status?: number;
  method?: string;
  route?: string;
  requestId?: string;
  userId?: string;
  username?: string;
  email?: string;
  ip?: string;
  code?: string;
  statement?: LogStatementShape;
}

export interface LogWindowResponse {
  rows: LogWindowRow[];
  /** true = more lines matched than were returned. */
  truncated: boolean;
}
