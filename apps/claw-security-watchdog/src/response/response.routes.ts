import type { IncomingMessage } from 'node:http';

import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { readCappedJsonBody } from '../alerting/http/read-capped-json-body';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { getResponseRuntime, type ResponseRuntime } from './index';
import {
  ADMIN_PROTECTION_MS,
  BLOCK_DURATION_MS,
  BLOCK_LIST_MAX,
  HOUR_MS,
  MAX_ACTIVE_BLOCKS,
  MAX_BLOCKS_PER_HOUR,
} from './response.constants';
import type { BlockerStatus, BlockRecord } from './response.types';

const BASE = '/api/admin/watchdog/response';
const UNBLOCK_PATH = /^\/api\/admin\/watchdog\/response\/blocks\/([A-Za-z0-9-]{1,64})\/unblock$/u;

export interface ResponseRouteDeps {
  runtime?: () => ResponseRuntime;
  sessions?: SessionStateLookup;
}

/** How the host helper stands on one active block. */
function enforcementOf(block: BlockRecord, blocker: BlockerStatus): string | null {
  if (block.status !== 'active') return null;
  if (blocker.state === 'missing' || blocker.state === 'stale') return 'waiting';
  if (blocker.applied.includes(block.address)) return 'applied';
  return blocker.refused.some((entry) => entry.address === block.address) ? 'refused' : 'waiting';
}

function toView(block: BlockRecord, blocker: BlockerStatus): Record<string, unknown> {
  return {
    id: block.id,
    address: block.address,
    status: block.status,
    kind: block.kind,
    reason: block.reason,
    requests: block.requests,
    createdAt: block.createdAt.toISOString(),
    expiresAt: block.expiresAt?.toISOString() ?? null,
    endedAt: block.endedAt?.toISOString() ?? null,
    endedByUserId: block.endedByUserId,
    skipReason: block.skipReason,
    enforcement: enforcementOf(block, blocker),
  };
}

async function overview(runtime: ResponseRuntime): Promise<Record<string, unknown>> {
  const [settings, activeCount, blockedLastHour, blocker] = await Promise.all([
    runtime.settings.get(),
    runtime.store.countActive(),
    runtime.store.countBlockedSince(new Date(Date.now() - HOUR_MS)),
    runtime.blockerStatus(),
  ]);
  return {
    enabled: settings.enabled,
    updatedAt: settings.updatedAt?.toISOString() ?? null,
    updatedByUserId: settings.updatedByUserId,
    activeCount,
    blockedLastHour,
    limits: {
      blockHours: BLOCK_DURATION_MS / HOUR_MS,
      maxActive: MAX_ACTIVE_BLOCKS,
      maxPerHour: MAX_BLOCKS_PER_HOUR,
      adminProtectionDays: ADMIN_PROTECTION_MS / (24 * HOUR_MS),
    },
    blocker: { state: blocker.state, checkedAt: blocker.checkedAt },
    adminAddressesKnown: runtime.adminsKnown(),
    listWriteFailing: runtime.service.isPublishFailing(),
  };
}

async function list(runtime: ResponseRuntime): Promise<Record<string, unknown>> {
  const [active, recent, blocker] = await Promise.all([
    runtime.store.listActive(),
    runtime.store.list(BLOCK_LIST_MAX),
    runtime.blockerStatus(),
  ]);
  return {
    active: active.map((block) => toView(block, blocker)),
    history: recent
      .filter((block) => block.status !== 'active')
      .map((block) => toView(block, blocker)),
  };
}

function parseEnabled(body: unknown): boolean {
  const enabled = (body as { enabled?: unknown } | null)?.enabled;
  if (typeof enabled !== 'boolean') {
    throw new HttpError(400, 'INVALID_INPUT', 'enabled must be true or false');
  }
  return enabled;
}

/** The auto-block API. null when the path and method are not one of ours. */
export async function routeResponse(
  request: IncomingMessage,
  url: URL,
  deps: ResponseRouteDeps = {},
): Promise<RouteResult | null> {
  const method = request.method ?? 'GET';
  const isOverview = method === 'GET' && url.pathname === BASE;
  const isList = method === 'GET' && url.pathname === `${BASE}/blocks`;
  const isSettings = method === 'POST' && url.pathname === `${BASE}/settings`;
  const blockId = method === 'POST' ? UNBLOCK_PATH.exec(url.pathname)?.[1] : undefined;
  if (!isOverview && !isList && !isSettings && blockId === undefined) return null;

  const admin = await authenticateLiveAdmin(
    request.headers.authorization,
    deps.sessions ?? lookupSessionState,
  );
  const runtime = (deps.runtime ?? getResponseRuntime)();

  if (isSettings) {
    const enabled = parseEnabled(await readCappedJsonBody(request));
    await runtime.settings.setEnabled(enabled, admin.id, new Date());
    return { statusCode: 200, body: await overview(runtime) };
  }
  if (blockId !== undefined) {
    const lifted = await runtime.service.unblock(blockId, admin.id);
    if (lifted === null) throw new HttpError(404, 'NOT_FOUND', 'No active block with that id');
    return { statusCode: 200, body: toView(lifted, await runtime.blockerStatus()) };
  }
  return { statusCode: 200, body: isList ? await list(runtime) : await overview(runtime) };
}
