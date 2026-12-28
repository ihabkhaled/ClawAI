import { assertSafeRequestUrl } from '@claw/shared-utilities/url-guard';
import { getAuthServiceUrl, getInterServiceAuthToken } from '../alerting/config';

// invariant(security): one internal call; the address block does not wait longer.
const REQUEST_TIMEOUT_MS = 10_000;
// invariant(security): the owner-set account block length, one value shared with ADR-282.
const BLOCK_DAYS = 7;
// invariant(security): how far back accounts on the address count, ADR-282.
const LOOKBACK_DAYS = 30;
// invariant(security): bound on ids read from one answer.
const MAX_USER_ID = 100;

export interface AccountBlockResult {
  blockedUserIds: string[];
  markedDevices: number;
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

function parseResult(value: unknown): AccountBlockResult {
  const source = record(value);
  const ids = source?.['blockedUserIds'];
  const devices = source?.['markedDevices'];
  if (!Array.isArray(ids) || typeof devices !== 'number' || !Number.isFinite(devices)) {
    throw new Error('the account block endpoint answered in an unknown shape');
  }
  return {
    blockedUserIds: ids
      .filter((id: unknown): id is string => typeof id === 'string' && id !== '')
      .slice(0, MAX_USER_ID),
    markedDevices: Math.max(0, Math.trunc(devices)),
  };
}

/**
 * Asks auth-service to block every account that attacked from this address in the last 30 days, for 7
 * days. Hostile-input in, one fixed POST out: no way to name another endpoint, another duration or a
 * caller-chosen lookback. A failure throws; the caller still blocks the address.
 */
export async function blockAccountsAt(ip: string, attackKind: string): Promise<AccountBlockResult> {
  const authServiceUrl = getAuthServiceUrl();
  const token = getInterServiceAuthToken();
  if (authServiceUrl === null || token === null || token === '') {
    throw new Error('AUTH_SERVICE_URL or INTER_SERVICE_AUTH_TOKEN is not set');
  }
  const url = assertSafeRequestUrl(`${authServiceUrl}/api/v1/internal/abuse/attack-block`);
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Service ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ip,
      attackKind: toAttackKind(attackKind),
      blockDays: BLOCK_DAYS,
      lookbackDays: LOOKBACK_DAYS,
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`the account block endpoint answered ${String(response.status)}`);
  }
  return parseResult(await response.json());
}
