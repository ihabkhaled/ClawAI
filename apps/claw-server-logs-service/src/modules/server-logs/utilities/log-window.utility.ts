import { LOG_WINDOW_MAX_BYTES, LOG_WINDOW_MAX_ROWS } from '../constants/log-window.constants';
import {
  DATABASE_SERVICE_PREFIX,
  NGINX_SERVICE_NAME,
  REQUEST_ID_PATTERN,
  USER_ID_PATTERN,
  USERNAME_PATTERN,
} from '../constants/log-window-fields.constants';
import type { LogWindowResponse, LogWindowRow, StoredWindowRow } from '../types/log-window.types';
import { toStatementShape } from './log-statement-shape.utility';
import {
  matching,
  toSafeCode,
  toSafeEmail,
  toSafeIp,
  toSafeLevel,
  toSafeMethod,
  toSafeRoute,
  toSafeStatus,
} from './log-window-fields.utility';
import { parseNginxAccessLine } from './nginx-access-line.utility';

/** Built field by field from checked values; the stored line itself is never copied. */
function toWindowRow(line: StoredWindowRow): LogWindowRow {
  const access = line.serviceName === NGINX_SERVICE_NAME ? parseNginxAccessLine(line.message) : {};
  const optional = {
    status: toSafeStatus(line.statusCode ?? access.statusCode),
    method: toSafeMethod(line.method ?? access.method),
    route: toSafeRoute(line.route ?? access.route),
    requestId: matching(line.requestId ?? access.requestId, REQUEST_ID_PATTERN),
    userId: matching(line.userId, USER_ID_PATTERN),
    username: matching(line.username, USERNAME_PATTERN),
    email: toSafeEmail(line.email),
    ip: toSafeIp(line.ip ?? access.ip),
    code: toSafeCode(line.errorCode, line.message),
    statement: line.serviceName.startsWith(DATABASE_SERVICE_PREFIX)
      ? toStatementShape(line.message)
      : undefined,
  };
  return {
    time: line.at.toISOString(),
    // The query only matches the allowed service names.
    service: line.serviceName,
    level: toSafeLevel(line.level),
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
  };
}

/** Allowlisted, capped rows of the stored lines. */
export function toLogWindowResponse(stored: StoredWindowRow[]): LogWindowResponse {
  const rows: LogWindowRow[] = [];
  let bytes = 0;
  for (const line of stored.slice(0, LOG_WINDOW_MAX_ROWS)) {
    const row = toWindowRow(line);
    bytes += Buffer.byteLength(JSON.stringify(row), 'utf8');
    if (bytes > LOG_WINDOW_MAX_BYTES) {
      break;
    }
    rows.push(row);
  }
  return { rows, truncated: rows.length < stored.length };
}
