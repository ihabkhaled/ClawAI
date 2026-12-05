import type { IncomingMessage, ServerResponse } from 'node:http';
import { assertWatchdogAdminPermission } from '../auth/assert-watchdog-admin-permission.js';
import { logger } from '../../shared/logger.js';
import { WatchdogHttpError } from '../types/http-route.types.js';
import { matchWatchdogRoute } from './match-watchdog-route.js';
import { readJsonBody } from './read-json-body.js';
import { WATCHDOG_ADMIN_SETTINGS_ROUTES } from './watchdog-admin-settings.routes.js';

function writeJson(response: ServerResponse, status: number, body: unknown): void {
  response.statusCode = status;
  if (body === undefined) {
    response.end();
    return;
  }
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify(body));
}

function writeError(response: ServerResponse, error: unknown): void {
  if (error instanceof WatchdogHttpError) {
    writeJson(response, error.status, {
      errorCode: error.errorCode,
      message: error.message,
      ...(error.details !== undefined && { details: error.details }),
    });
    return;
  }
  logger.error({ err: error }, 'watchdog admin-settings request failed unexpectedly');
  writeJson(response, 500, { errorCode: 'INTERNAL_ERROR', message: 'Something went wrong' });
}

/**
 * Mountable dispatch function: given a request whose path starts with
 * `/watchdog/admin/...`, verifies the admin-auth guard, matches it against
 * `WATCHDOG_ADMIN_SETTINGS_ROUTES`, runs the handler and writes the
 * response. Returns `true` when it handled the request, `false` when the
 * path/method didn't match anything here — so a future combined dispatcher
 * can fall through to its own routes.
 */
export async function handleWatchdogAdminSettingsRequest(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<boolean> {
  const url = new URL(request.url ?? '/', 'http://watchdog.internal');
  const pathSegments = url.pathname.split('/').filter((segment) => segment !== '');

  const matched = matchWatchdogRoute(
    WATCHDOG_ADMIN_SETTINGS_ROUTES,
    request.method ?? 'GET',
    pathSegments,
  );
  if (matched === undefined) {
    return false;
  }

  try {
    const user = await assertWatchdogAdminPermission(request.headers.authorization);
    const body = await readJsonBody(request);
    const result = await matched.route.handler(request, { params: matched.params, user, body });
    writeJson(response, result.status, result.body);
  } catch (error) {
    writeError(response, error);
  }
  return true;
}
