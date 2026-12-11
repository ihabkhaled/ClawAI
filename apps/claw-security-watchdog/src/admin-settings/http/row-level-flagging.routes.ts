// The row-level flagging switch on the dashboard API (`/api/admin/watchdog/row-flagging`). The
// rest of this module's routes (`/watchdog/admin/*`) are never routed by nginx; this one is.
import type { IncomingMessage } from 'node:http';

import type { RouteResult } from '../../alerting/http/admin-watchdog-alerts.routes.js';
import { authenticateLiveAdmin } from '../../alerting/http/authenticate-admin-request.js';
import { HttpError } from '../../alerting/http/http-error.js';
import { readCappedJsonBody } from '../../alerting/http/read-capped-json-body.js';
import {
  lookupSessionState,
  type SessionStateLookup,
} from '../../alerting/http/session-state-lookup.js';
import { logger } from '../../shared/logger.js';
import {
  getRowLevelFlagging,
  setRowLevelFlagging,
} from '../services/row-level-flagging.service.js';

export const ROW_FLAGGING_PATH = '/api/admin/watchdog/row-flagging';

export interface RowLevelFlaggingRouteDeps {
  sessions?: SessionStateLookup;
}

function parseEnabled(body: unknown): boolean {
  const enabled = (body as { enabled?: unknown } | null)?.enabled;
  if (typeof enabled !== 'boolean') {
    throw new HttpError(400, 'INVALID_INPUT', 'enabled must be true or false');
  }
  return enabled;
}

/** null when the path and method are not one of ours. */
export async function routeRowLevelFlagging(
  request: IncomingMessage,
  url: URL,
  deps: RowLevelFlaggingRouteDeps = {},
): Promise<RouteResult | null> {
  const method = request.method ?? 'GET';
  const isRead = method === 'GET' && url.pathname === ROW_FLAGGING_PATH;
  const isSave = method === 'POST' && url.pathname === `${ROW_FLAGGING_PATH}/settings`;
  if (!isRead && !isSave) return null;

  const admin = await authenticateLiveAdmin(
    request.headers.authorization,
    deps.sessions ?? lookupSessionState,
  );
  if (isRead) return { statusCode: 200, body: await getRowLevelFlagging() };

  const enabled = parseEnabled(await readCappedJsonBody(request));
  const view = await setRowLevelFlagging(enabled, admin.id);
  logger.info({ adminId: admin.id, enabled }, 'row-level flagging changed by an admin');
  return { statusCode: 200, body: view };
}
