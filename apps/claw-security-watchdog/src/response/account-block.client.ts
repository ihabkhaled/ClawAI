import { assertSafeRequestUrl } from '@claw/shared-utilities/url-guard';
import { getAuthServiceUrl, getInterServiceAuthToken } from '../alerting/config';
import { ACCOUNT_BLOCK_DAYS } from './response.constants';

// invariant(security): one internal call; the address block does not wait longer.
const REQUEST_TIMEOUT_MS = 10_000;
// invariant(security): how far back accounts on the address count, ADR-282.
const LOOKBACK_DAYS = 30;
// invariant(security): bound on ids read from one answer; auth-service acts on at most this many.
const MAX_ACCOUNT_IDS = 200;
const BLOCK_PATH = '/api/v1/internal/abuse/attack-block';
const UNBLOCK_PATH = '/api/v1/internal/abuse/attack-unblock';

export interface AccountBlockResult {
  blockedUserIds: string[];
  /** Every account acted on: what an unblock must undo. Null when auth-service did not say. */
  accountIds: string[] | null;
  markedDevices: number;
}

export interface AccountUnblockRequest {
  ip: string;
  blockedAt: Date;
  /** The administrator who clicked. */
  actorUserId: string;
  /** Null when not known: auth-service then finds the accounts by address and time. */
  accountIds: string[] | null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

/** The auth-service spelling of a detector kind: 'attack-served' becomes 'ATTACK_SERVED'. */
export function toAttackKind(kind: string): string {
  return kind
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function idList(value: readonly unknown[]): string[] {
  return value
    .filter((id: unknown): id is string => typeof id === 'string' && id !== '')
    .slice(0, MAX_ACCOUNT_IDS);
}

function parseResult(value: unknown): AccountBlockResult {
  const source = record(value);
  const ids = source?.['blockedUserIds'];
  const accounts = source?.['accountIds'];
  const devices = source?.['markedDevices'];
  if (!Array.isArray(ids) || typeof devices !== 'number' || !Number.isFinite(devices)) {
    throw new Error('the account block endpoint answered in an unknown shape');
  }
  return {
    blockedUserIds: idList(ids),
    accountIds: Array.isArray(accounts) ? idList(accounts) : null,
    markedDevices: Math.max(0, Math.trunc(devices)),
  };
}

async function postToAuth(path: string, body: Record<string, unknown>): Promise<Response> {
  const authServiceUrl = getAuthServiceUrl();
  const token = getInterServiceAuthToken();
  if (authServiceUrl === null || token === null || token === '') {
    throw new Error('AUTH_SERVICE_URL or INTER_SERVICE_AUTH_TOKEN is not set');
  }
  const response = await fetch(assertSafeRequestUrl(`${authServiceUrl}${path}`), {
    method: 'POST',
    headers: {
      Authorization: `Service ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`the account block endpoint answered ${String(response.status)}`);
  }
  return response;
}

/**
 * Asks auth-service to block every account that attacked from this address in the last 30 days, for 7
 * days. Hostile-input in, one fixed POST out: no way to name another endpoint, another duration or a
 * caller-chosen lookback. A failure throws; the caller still blocks the address.
 */
export async function blockAccountsAt(ip: string, attackKind: string): Promise<AccountBlockResult> {
  const response = await postToAuth(BLOCK_PATH, {
    ip,
    attackKind: toAttackKind(attackKind),
    blockDays: ACCOUNT_BLOCK_DAYS,
    lookbackDays: LOOKBACK_DAYS,
  });
  return parseResult(await response.json());
}

/** Undoes what one address block did to accounts and devices. Safe to repeat; a failure throws. */
export async function unblockAccountsAt(request: AccountUnblockRequest): Promise<void> {
  await postToAuth(UNBLOCK_PATH, {
    ip: request.ip,
    blockedAt: request.blockedAt.toISOString(),
    actorUserId: request.actorUserId,
    ...(request.accountIds === null ? {} : { accountIds: request.accountIds }),
  });
}
