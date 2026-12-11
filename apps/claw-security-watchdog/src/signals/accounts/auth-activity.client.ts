import { assertSafeRequestUrl } from '@claw/shared-utilities/url-guard';
import { getAuthServiceUrl, getInterServiceAuthToken } from '../../alerting/config';
import type {
  AuthActivityEntry,
  AuthActivityPage,
  AuthActivityType,
  AuthOrigin,
} from './auth-activity.types';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_TEXT = 300;
const TYPES: readonly AuthActivityType[] = ['sign-in-ok', 'sign-in-failed', 'session-refresh'];

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value.slice(0, MAX_TEXT) : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function toOrigin(value: Record<string, unknown>): AuthOrigin {
  return {
    ipAddress: text(value['ipAddress']),
    countryCode: text(value['countryCode']),
    userAgent: text(value['userAgent']),
    os: text(value['os']),
    browser: text(value['browser']),
  };
}

function toEntry(value: unknown): AuthActivityEntry | null {
  const source = record(value);
  if (source === null) return null;
  const type = TYPES.find((candidate) => candidate === source['type']);
  const seq = source['seq'];
  const at = text(source['at']);
  const accountKey = text(source['accountKey']);
  if (type === undefined || typeof seq !== 'number' || at === null || accountKey === null) {
    return null;
  }
  if (Number.isNaN(Date.parse(at))) return null;
  const start = record(source['start']);
  return {
    ...toOrigin(source),
    seq,
    at,
    type,
    accountKey,
    account: text(source['account']) ?? '***',
    sessionId: text(source['sessionId']),
    client: text(source['client']),
    start: start === null ? null : toOrigin(start),
  };
}

export function parseAuthActivityPage(value: unknown): AuthActivityPage {
  const source = record(value);
  const head = source?.['head'];
  const entries = source?.['entries'];
  if (typeof head !== 'number' || !Array.isArray(entries)) {
    throw new Error('the sign-in feed answered in an unknown shape');
  }
  return { head, entries: entries.flatMap((item: unknown) => toEntry(item) ?? []) };
}

export async function fetchAuthActivity(after: number): Promise<AuthActivityPage> {
  const authServiceUrl = getAuthServiceUrl();
  const token = getInterServiceAuthToken();
  if (authServiceUrl === null || token === null) {
    throw new Error('AUTH_SERVICE_URL or INTER_SERVICE_AUTH_TOKEN is not set');
  }
  const url = assertSafeRequestUrl(
    `${authServiceUrl}/api/v1/internal/security-activity?after=${String(Math.trunc(after))}`,
  );
  const response = await fetch(url, {
    headers: { Authorization: `Service ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`the sign-in feed answered ${String(response.status)}`);
  }
  return parseAuthActivityPage(await response.json());
}
