import type { IncomingMessage } from 'node:http';

import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { readCappedJsonBody } from '../alerting/http/read-capped-json-body';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { clientAddress } from '../self-protection/client-address';
import { logger } from '../shared/logger';
import { accountsHeldUntil, canUnblock } from './account-hold';
import { getResponseRuntime, type ResponseRuntime } from './index';
import {
  ADMIN_PROTECTION_MS,
  BLOCK_DURATION_MS,
  BLOCK_LIST_MAX,
  HOUR_MS,
  MAX_ACTIVE_BLOCKS,
  MAX_BLOCKS_PER_HOUR,
  MAX_MANUAL_REASON_LENGTH,
  MIN_MANUAL_REASON_LENGTH,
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
  const now = Date.now();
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
    canUnblock: canUnblock(block, now),
    accountsBlockedUntil: accountsHeldUntil(block, now)?.toISOString() ?? null,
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

function parseManualBlock(body: unknown): { address: string; reason: string } {
  const input = body as { address?: unknown; reason?: unknown } | null;
  const address = input?.address;
  const reason =
    typeof input?.reason === 'string' ? input.reason.replace(/\p{Cc}+/gu, ' ').trim() : '';
  if (typeof address !== 'string' || address === '' || address.length > 45) {
    throw new HttpError(400, 'INVALID_INPUT', 'address must be one IP address');
  }
  if (reason.length < MIN_MANUAL_REASON_LENGTH || reason.length > MAX_MANUAL_REASON_LENGTH) {
    throw new HttpError(
      400,
      'INVALID_INPUT',
      `reason must be ${String(MIN_MANUAL_REASON_LENGTH)} to ${String(MAX_MANUAL_REASON_LENGTH)} characters`,
    );
  }
  return { address, reason };
}

async function blockByHand(
  runtime: ResponseRuntime,
  request: IncomingMessage,
  userId: string,
): Promise<RouteResult> {
  const input = parseManualBlock(await readCappedJsonBody(request));
  const result = await runtime.service.blockByAdmin({
    ...input,
    userId,
    requesterAddress: clientAddress(request),
  });
  if (!result.ok) {
    throw new HttpError(409, 'BLOCK_REFUSED', `Not blocked: ${result.refusal}`);
  }
  return { statusCode: 200, body: toView(result.record, await runtime.blockerStatus()) };
}

async function unblock(
  runtime: ResponseRuntime,
  blockId: string,
  userId: string,
): Promise<RouteResult> {
  let lifted: BlockRecord | null;
  try {
    lifted = await runtime.service.unblock(blockId, userId);
  } catch (error) {
    logger.error({ error: String(error), blockId }, 'auto-block: the unblock did not finish');
    throw new HttpError(503, 'UNBLOCK_FAILED', 'Not everything could be unblocked. Try again');
  }
  if (lifted === null) throw new HttpError(404, 'NOT_FOUND', 'Nothing to unblock with that id');
  return { statusCode: 200, body: toView(lifted, await runtime.blockerStatus()) };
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
  const isBlock = method === 'POST' && url.pathname === `${BASE}/blocks`;
  const blockId = method === 'POST' ? UNBLOCK_PATH.exec(url.pathname)?.[1] : undefined;
  if (!isOverview && !isList && !isSettings && !isBlock && blockId === undefined) return null;

  const admin = await authenticateLiveAdmin(
    request.headers.authorization,
    deps.sessions ?? lookupSessionState,
  );
  const runtime = (deps.runtime ?? getResponseRuntime)();

  if (isBlock) return blockByHand(runtime, request, admin.id);
  if (isSettings) {
    const enabled = parseEnabled(await readCappedJsonBody(request));
    await runtime.settings.setEnabled(enabled, admin.id, new Date());
    return { statusCode: 200, body: await overview(runtime) };
  }
  if (blockId !== undefined) return unblock(runtime, blockId, admin.id);
  return { statusCode: 200, body: isList ? await list(runtime) : await overview(runtime) };
}
