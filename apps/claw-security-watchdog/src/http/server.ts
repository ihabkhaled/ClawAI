// This service's one real HTTP entrypoint. Several subsystems built their own mountable HTTP
// handling in isolation (self-protection's heartbeat handler, alerting's admin routes,
// admin-settings' admin routes) but none of them bind a socket on their own by default — this is
// the one place that creates a single `node:http` server and mounts all three, in order:
//
//   1. GET /health/heartbeat               (self-protection, every detail, never routed)
//      GET /health/public-check            (self-protection, ok / not ok only, routed by nginx)
//   2. /api/admin/watchdog/*               (alerting)
//   3. /watchdog/admin/*                   (admin-settings)
//
// 2 and 3 sit behind the self-protection gate (request limit, temporary ban for forged tokens).
//
// `src/main.ts` calls `startWatchdogHttpServer()` once at boot, alongside the watcher
// auto-discovery loop and the other cross-cutting `start()` calls (retention, alerting). This
// file is the one place in the service that imports `node:http` to bind a real listener (rules/13
// — alerting's own `http/server.ts` still imports it directly for its own standalone/test use).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { handleWatchdogAdminSettingsRequest } from '../admin-settings/http/handle-watchdog-admin-settings-request.js';
import { createAdminApiGate, type AdminApiRefusal } from '../alerting/http/admin-api-gate.js';
import { getAlertingHttpPort, handleWatchdogAlertingRequest } from '../alerting/index.js';
import { logger } from '../shared/logger.js';
import {
  clientAddress,
  createHealthRequestHandler,
  createHeartbeatThrottle,
  createPublicCheckHandler,
  createSelfProtectionRuntime,
  loadSelfProtectionConfig,
  getWatcherSnapshot,
  type MinimalHeartbeatResponse,
  type SelfProtectionRuntime,
} from '../self-protection/index.js';
import {
  HeartbeatHistoryRecorder,
  MongoHeartbeatHistoryWriter,
  startHeartbeatHistoryRecorder,
} from '../explorer/index.js';

/** Fixed path of the self-protection heartbeat endpoint — see `admin-settings`'s
 *  `WATCHDOG_HEARTBEAT_PATH`, kept as a local literal here too so this file never has to import
 *  across into `admin-settings/constants` just for one string. */
const HEARTBEAT_PATH = '/health/heartbeat';

/** Liveness for health-service and the container check: 200 while the process serves requests. No data,
 *  no auth; never routed by nginx. Unlike the heartbeat it does not turn 503 when watchers are idle. */
const HEALTH_PATH = '/api/v1/health';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toMinimalHeartbeatResponse(response: ServerResponse): MinimalHeartbeatResponse {
  const minimalResponse: MinimalHeartbeatResponse = {
    status(code: number) {
      response.statusCode = code;
      return minimalResponse;
    },
    json(body: unknown) {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(body));
    },
  };
  return minimalResponse;
}

/** The routed path is `/api/v1/watchdog-check`; nginx rewrites it to this one. */
const PUBLIC_CHECK_PATH = '/health/public-check';

/** Everything under these is an admin surface. */
const ADMIN_PATH_PREFIXES = ['/api/admin/watchdog', '/watchdog/admin'] as const;

type HealthRoute = (request: IncomingMessage, response: ServerResponse) => Promise<void>;

/** One throttle per server instance (not per request), so its state is shared across requests. */
function createHealthRoutes(runtime: SelfProtectionRuntime): Map<string, HealthRoute> {
  const config = loadSelfProtectionConfig();
  const heartbeat = createHealthRequestHandler(runtime.readHealth, createHeartbeatThrottle(config));
  const publicCheck = createPublicCheckHandler(runtime.readHealth, createHeartbeatThrottle(config));
  return new Map<string, HealthRoute>([
    [
      HEARTBEAT_PATH,
      // The socket address only: `X-Forwarded-For` is whatever the caller typed, and a new value
      // per request would never reach the limit.
      (request, response) =>
        heartbeat({ ip: request.socket.remoteAddress }, toMinimalHeartbeatResponse(response)),
    ],
    [
      PUBLIC_CHECK_PATH,
      (request, response) => {
        response.setHeader('Cache-Control', 'no-store');
        return publicCheck({ ip: clientAddress(request) }, toMinimalHeartbeatResponse(response));
      },
    ],
  ]);
}

function writeRefusal(response: ServerResponse, refusal: AdminApiRefusal): void {
  response.statusCode = refusal.statusCode;
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Retry-After', String(refusal.retryAfterSeconds));
  response.end(
    JSON.stringify({
      message: 'Too many requests',
      code: refusal.errorCode,
      errorCode: refusal.errorCode,
    }),
  );
}

/**
 * A path that tries to climb out of the prefix nginx routed it under (`..`, a backslash, or the encoded
 * dot, slash or backslash) is refused before routing, so one routed dashboard path can never be walked
 * to the heartbeat or settings surfaces. Checked on the raw URL, before `new URL` would normalise it.
 */
const PATH_ESCAPE_PATTERN = /\.\.|\\|%2e|%2f|%5c/iu;

export function isPathEscapeAttempt(rawUrl: string): boolean {
  const queryStart = rawUrl.indexOf('?');
  return PATH_ESCAPE_PATTERN.test(queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart));
}

/** The path of a request target, or null for one no URL parser accepts (`//[`, `//a:b`, `//%`). */
function parsePathname(rawUrl: string): string | null {
  try {
    return new URL(rawUrl, 'http://watchdog.internal').pathname;
  } catch {
    return null;
  }
}

function writeBadRequest(response: ServerResponse): void {
  response.statusCode = 400;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ message: 'Bad request', errorCode: 'BAD_REQUEST' }));
}

function writeNotFound(response: ServerResponse): void {
  response.statusCode = 404;
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({ message: 'Not found', errorCode: 'NOT_FOUND' }));
}

export type WatchdogHttpRequestListener = (
  request: IncomingMessage,
  response: ServerResponse,
) => void;

/**
 * Builds the combined request listener without binding any socket — used by
 * `startWatchdogHttpServer` and directly by integration tests that want a real server on an
 * ephemeral port.
 */
export function createWatchdogHttpRequestListener(
  runtime: SelfProtectionRuntime = createSelfProtectionRuntime(),
): WatchdogHttpRequestListener {
  const healthRoutes = createHealthRoutes(runtime);
  const adminGate = createAdminApiGate();

  return (request, response) => {
    void (async () => {
      const method = request.method ?? 'GET';
      if (isPathEscapeAttempt(request.url ?? '/')) {
        writeNotFound(response);
        return;
      }
      const pathname = parsePathname(request.url ?? '/');
      if (pathname === null) {
        writeBadRequest(response);
        return;
      }

      try {
        if (method === 'GET' && pathname === HEALTH_PATH) {
          response.setHeader('Content-Type', 'application/json');
          response.end(JSON.stringify({ status: 'ok', service: 'security-watchdog' }));
          return;
        }

        const healthRoute = method === 'GET' ? healthRoutes.get(pathname) : undefined;
        if (healthRoute !== undefined) {
          await healthRoute(request, response);
          return;
        }

        if (ADMIN_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
          const refusal = await adminGate(request);
          if (refusal !== null) {
            writeRefusal(response, refusal);
            return;
          }
        }

        const handledByAlerting = await handleWatchdogAlertingRequest(request, response);
        if (handledByAlerting) {
          return;
        }

        const handledByAdminSettings = await handleWatchdogAdminSettingsRequest(request, response);
        if (handledByAdminSettings) {
          return;
        }

        writeNotFound(response);
      } catch (error) {
        logger.error({ error: describeError(error) }, 'watchdog HTTP server: unhandled error');
        if (!response.headersSent) {
          response.statusCode = 500;
          response.setHeader('Content-Type', 'application/json');
          response.end(
            JSON.stringify({ message: 'Internal server error', errorCode: 'INTERNAL_ERROR' }),
          );
        }
      }
    })();
  };
}

/**
 * Starts this service's one real HTTP server, with every cross-cutting HTTP surface mounted.
 * Reuses `WATCHDOG_ALERTING_HTTP_PORT` (`alerting/config.ts#getAlertingHttpPort`, default 4100)
 * as the single port/env var for the whole combined server, rather than inventing a second one —
 * alerting picked that name first. Binds on `host` (default every interface inside the
 * container; no port is ever published to the host or public network, see README.md).
 */
export function startWatchdogHttpServer(
  port: number = getAlertingHttpPort(),
  host: string = '0.0.0.0',
  runBackgroundJobs: boolean = true,
): Promise<Server> {
  const runtime = createSelfProtectionRuntime();
  const server = createServer(createWatchdogHttpRequestListener(runtime));
  // Before listening, and before any watcher has finished loading, so the first event is chained.
  if (runBackgroundJobs) {
    server.once('close', runtime.start());
  }

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      logger.info({ port, host }, 'watchdog HTTP server listening');
      if (runBackgroundJobs) {
        const stop = startHeartbeatHistoryRecorder(
          new HeartbeatHistoryRecorder(new MongoHeartbeatHistoryWriter(), getWatcherSnapshot),
          (error: unknown) =>
            logger.warn({ error: describeError(error) }, 'heartbeat history tick failed'),
        );
        server.once('close', stop);
      }
      resolve(server);
    });
  });
}
