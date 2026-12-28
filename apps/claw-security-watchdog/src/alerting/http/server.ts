// The one place this module imports `node:http` directly (rules/13). This service has no
// NestJS/Express layer (CLAUDE.md: "do not introduce @nestjs/* here"), so the alerting module
// brings its own minimal HTTP surface for the two admin routes the task calls for — binding only
// on the internal docker network, never a published port (README.md).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import {
  contentDispositionHeader,
  ContentDispositionType,
} from '@claw/shared-utilities/content-disposition';
import { logger } from '../../shared/logger';
import {
  handleInsights,
  handleSearchEvents,
  handleSearchHeartbeatHistory,
} from '../../explorer/explorer.routes';
import { handleExport } from '../../explorer/export.routes';
import { MongoExplorerReader } from '../../explorer/mongo-explorer';
import { MongoSearchReader } from '../../explorer/mongo-search';
import {
  handleAlertDetail,
  handleSearchActions,
  handleSearchAlerts,
} from '../../explorer/search.routes';
import type { AlertDetailReaderPort } from '../../explorer/alert-detail';
import { evidenceLimits, evidenceSettingsStore } from '../../evidence';
import { routeEvidenceSettings } from '../../evidence/evidence-settings.routes';
import { routeRowLevelFlagging } from '../../admin-settings/http/row-level-flagging.routes';
import { routeAiAlerts } from '../../ai-alerts/ai-alerts.routes';
import { handleAcceptOwnPass } from './own-pass.routes';
import { routeDashboard } from '../../dashboard/dashboard.routes';
import { routeResponse } from '../../response/response.routes';
import { routeIpIntel } from '../../ip-intel/ip-intel.routes';
import { routeOperations } from '../../operations/operations.routes';
import { routeSignals } from '../../signals/signals.routes';
import { routeTriage } from '../../triage/triage.routes';
import type {
  ExplorerReaderPort,
  ExportReaderPort,
  SearchReaderPort,
} from '../../explorer/explorer.types';
import { WatchdogAlertStore } from '../mongo/watchdog-alert-store';
import { WatchdogDashboardReader } from '../mongo/watchdog-dashboard-reader';
import type { WatchdogAlertStorePort, WatchdogDashboardReaderPort } from '../types/ports.types';
import {
  handleAckAlert,
  handleListActions,
  handleListAlerts,
  handleListHeartbeats,
  type RouteResult,
} from './admin-watchdog-alerts.routes';
import { HttpError } from './http-error';
import { matchWatchdogAlertsRoute } from './match-route.utility';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sendJson(response: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(payload);
}

function sendResult(response: ServerResponse, result: RouteResult): void {
  if (result.file === undefined) {
    sendJson(response, result.statusCode, result.body);
    return;
  }
  response.writeHead(result.statusCode, {
    'content-type': result.file.contentType,
    'content-disposition': contentDispositionHeader(
      ContentDispositionType.ATTACHMENT,
      result.file.filename,
    ),
    'x-watchdog-export-truncated': String(result.file.truncated),
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  });
  response.end(String(result.body));
}

/** Triage, dashboard and address routes: each answers null for a path that is not its own. */
async function routeFeatureModules(
  request: IncomingMessage,
  url: URL,
): Promise<RouteResult | null> {
  const authorizationHeader = request.headers.authorization;
  const ownPass =
    request.method === 'POST' && url.pathname === '/api/admin/watchdog/own-pass'
      ? await handleAcceptOwnPass(authorizationHeader, request)
      : null;
  return (
    ownPass ??
    (await routeTriage(request, url)) ??
    (await routeDashboard(request, url)) ??
    (await routeSignals(request, url)) ??
    (await routeIpIntel(request, url)) ??
    (await routeOperations(request, url)) ??
    (await routeResponse(request, url)) ??
    (await routeRowLevelFlagging(request, url)) ??
    (await routeEvidenceSettings(request, url, {
      store: evidenceSettingsStore,
      limits: evidenceLimits,
    })) ??
    (await routeAiAlerts(request, url))
  );
}

async function routeRequest(
  request: IncomingMessage,
  store: WatchdogAlertStorePort,
  reader: WatchdogDashboardReaderPort,
  explorer: ExplorerReaderPort,
  search: SearchReaderPort & ExportReaderPort & AlertDetailReaderPort,
): Promise<RouteResult | null> {
  const method = request.method ?? 'GET';
  const url = new URL(request.url ?? '/', 'http://watchdog-alerting.internal');
  const matched = matchWatchdogAlertsRoute(method, url.pathname);
  if (matched === null) {
    return routeFeatureModules(request, url);
  }
  const authorizationHeader = request.headers.authorization;
  if (matched.kind === 'list') {
    return handleListAlerts(authorizationHeader, url.searchParams.get('limit'), store);
  }
  if (matched.kind === 'heartbeats') {
    return handleListHeartbeats(authorizationHeader, reader);
  }
  if (matched.kind === 'events') {
    return handleSearchEvents(authorizationHeader, url.searchParams, explorer);
  }
  if (matched.kind === 'heartbeat-history') {
    return handleSearchHeartbeatHistory(authorizationHeader, url.searchParams, explorer);
  }
  if (matched.kind === 'insights') {
    return handleInsights(authorizationHeader, url.searchParams, explorer);
  }
  if (matched.kind === 'alerts-search') {
    return handleSearchAlerts(authorizationHeader, url.searchParams, search);
  }
  if (matched.kind === 'alert-detail') {
    return handleAlertDetail(authorizationHeader, matched.id, search);
  }
  if (matched.kind === 'actions-search') {
    return handleSearchActions(authorizationHeader, url.searchParams, search);
  }
  if (matched.kind === 'export') {
    return handleExport(authorizationHeader, url.searchParams, search);
  }
  if (matched.kind === 'actions') {
    return handleListActions(authorizationHeader, url.searchParams.get('limit'), reader);
  }
  return handleAckAlert(authorizationHeader, matched.id, store);
}

/**
 * Mountable dispatcher for the alerting admin HTTP surface: every `/api/admin/watchdog/*` route of
 * `match-route.utility.ts`. Same contract as the admin-settings module's
 * `handleWatchdogAdminSettingsRequest` — returns `true` when it handled the request (and has
 * already written the response), `false` when the path/method matched nothing here, so a
 * combined dispatcher (`src/http/server.ts`) can fall through to its own routes. This is what
 * lets this service's single HTTP entrypoint mount these routes without this module binding a
 * second listener on the same port.
 */
export async function handleWatchdogAlertingRequest(
  request: IncomingMessage,
  response: ServerResponse,
  store: WatchdogAlertStorePort = new WatchdogAlertStore(),
  reader: WatchdogDashboardReaderPort = new WatchdogDashboardReader(),
  explorer: ExplorerReaderPort = new MongoExplorerReader(),
  search: SearchReaderPort & ExportReaderPort & AlertDetailReaderPort = new MongoSearchReader(),
): Promise<boolean> {
  try {
    const result = await routeRequest(request, store, reader, explorer, search);
    if (result === null) {
      return false;
    }
    sendResult(response, result);
  } catch (error) {
    if (error instanceof HttpError) {
      sendJson(response, error.statusCode, {
        code: error.errorCode,
        message: error.message,
        errorCode: error.errorCode,
      });
      return true;
    }
    logger.error({ error: describeError(error) }, 'watchdog alerting HTTP: unhandled error');
    sendJson(response, 500, { message: 'Internal server error', errorCode: 'INTERNAL_ERROR' });
  }
  return true;
}

/**
 * Starts the alerting admin HTTP surface as its own standalone `node:http` server — used by this
 * module's own tests/standalone use. The service's real boot path mounts
 * `handleWatchdogAlertingRequest` into the one combined HTTP server instead (`src/http/server.ts`),
 * so the port is bound exactly once; see `alerting/index.ts#start`'s `startHttpServer` option.
 * Listens on `host` (default every interface inside the container — see README.md, no port is
 * ever published to the host or public network) and `port` (see `config.ts#getAlertingHttpPort`).
 */
export function startWatchdogAlertingServer(
  port: number,
  host: string = '0.0.0.0',
  store: WatchdogAlertStorePort = new WatchdogAlertStore(),
): Promise<Server> {
  const server = createServer((request, response) => {
    void handleWatchdogAlertingRequest(request, response, store);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      logger.info({ port, host }, 'watchdog alerting HTTP server listening');
      resolve(server);
    });
  });
}
