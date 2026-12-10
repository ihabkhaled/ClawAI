import type { IncomingMessage } from 'node:http';
import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { lookupSessionState } from '../alerting/http/session-state-lookup';
import { MAX_BODY_BYTES } from './triage.constants';
import { mongoTriageRepository } from './triage.repository';
import {
  addNote,
  bulkAcknowledge,
  createSuppression,
  falsePositiveReport,
  getTriage,
  listSuppressions,
  resolveAlert,
  revokeSuppression,
  snoozeAlert,
} from './triage.service';
import type { TriageDeps } from './triage.types';
import {
  parseBulkAck,
  parseId,
  parseNote,
  parseResolve,
  parseSnooze,
  parseSuppression,
} from './triage.validation';

const BASE = '/api/admin/watchdog/';

interface TriageRequest {
  deps: TriageDeps;
  adminId: string;
  /** The `:id` segment, still unchecked. */
  id: string | undefined;
  body: () => Promise<unknown>;
}

interface TriageRoute {
  method: 'GET' | 'POST';
  pattern: RegExp;
  run: (request: TriageRequest) => Promise<unknown>;
}

const ROUTES: readonly TriageRoute[] = [
  {
    method: 'POST',
    pattern: /^alerts\/([^/]+)\/notes$/,
    run: async ({ deps, adminId, id, body }) =>
      addNote(deps, parseId(id), parseNote(await body()), adminId),
  },
  {
    method: 'POST',
    pattern: /^alerts\/([^/]+)\/snooze$/,
    run: async ({ deps, adminId, id, body }) =>
      snoozeAlert(deps, parseId(id), parseSnooze(await body()), adminId),
  },
  {
    method: 'POST',
    pattern: /^alerts\/([^/]+)\/resolve$/,
    run: async ({ deps, adminId, id, body }) =>
      resolveAlert(deps, parseId(id), parseResolve(await body()), adminId),
  },
  {
    method: 'GET',
    pattern: /^alerts\/([^/]+)\/triage$/,
    run: async ({ deps, id }) => getTriage(deps, parseId(id)),
  },
  {
    method: 'POST',
    pattern: /^alerts-bulk-ack$/,
    run: async ({ deps, adminId, body }) =>
      bulkAcknowledge(deps, parseBulkAck(await body()), adminId),
  },
  { method: 'GET', pattern: /^suppressions$/, run: async ({ deps }) => listSuppressions(deps) },
  {
    method: 'POST',
    pattern: /^suppressions$/,
    run: async ({ deps, adminId, body }) =>
      createSuppression(deps, parseSuppression(await body()), adminId),
  },
  {
    method: 'POST',
    pattern: /^suppressions\/([^/]+)\/revoke$/,
    run: async ({ deps, adminId, id }) => revokeSuppression(deps, parseId(id), adminId),
  },
  {
    method: 'GET',
    pattern: /^false-positives$/,
    run: async ({ deps }) => falsePositiveReport(deps),
  },
];

/**
 * The JSON body, capped. An oversized one is drained and dropped rather than the socket destroyed, so
 * the caller still gets the 413.
 */
async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  if (size > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the allowed size');
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  }
}

/** The triage API under `/api/admin/watchdog/`. null when the path and method are not one of ours. */
export async function routeTriage(
  request: IncomingMessage,
  url: URL,
  deps: TriageDeps = {
    repository: mongoTriageRepository,
    sessions: lookupSessionState,
    now: () => new Date(),
  },
): Promise<RouteResult | null> {
  if (!url.pathname.startsWith(BASE)) return null;
  const path = url.pathname.slice(BASE.length);
  const route = ROUTES.find(
    (candidate) => candidate.method === request.method && candidate.pattern.test(path),
  );
  if (route === undefined) return null;
  const admin = await authenticateLiveAdmin(request.headers.authorization, deps.sessions);
  const body = await route.run({
    deps,
    adminId: admin.id,
    id: route.pattern.exec(path)?.[1],
    body: () => readBody(request),
  });
  return { statusCode: 200, body };
}
