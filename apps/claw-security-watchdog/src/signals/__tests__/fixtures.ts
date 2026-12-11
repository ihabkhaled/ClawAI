import type { EdgeLogFields, ParsedNginxAccessLine } from '../../watchers/log/types';
import type { AuthActivityEntry } from '../accounts/auth-activity.types';

/** A documentation-range address: never a real visitor. */
export const VISITOR = '203.0.113.7';
export const NOW = Date.parse('2026-01-10T12:00:00.000Z');

export function accessLine(overrides: Partial<ParsedNginxAccessLine> = {}): ParsedNginxAccessLine {
  return {
    kind: 'nginx-access',
    time: new Date(NOW),
    remoteAddr: VISITOR,
    method: 'GET',
    path: '/',
    protocol: 'HTTP/1.1',
    status: 200,
    bytesSent: 100,
    referer: '-',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/140.0',
    crawlerVerdict: '-',
    crawlerClaimed: '-',
    raw: '',
    ...overrides,
  };
}

export function edgeFields(overrides: Partial<EdgeLogFields> = {}): EdgeLogFields {
  return {
    requestId: 'r1',
    requestTime: 0.1,
    upstreamStatus: '200',
    upstreamAddr: '172.18.0.5:4001',
    host: 'example.test',
    requestLength: 200,
    scannerProbe: false,
    limitReqStatus: 'PASSED',
    ...overrides,
  };
}

export function authEntry(overrides: Partial<AuthActivityEntry> = {}): AuthActivityEntry {
  return {
    seq: 1,
    at: new Date(NOW).toISOString(),
    type: 'sign-in-failed',
    accountKey: 'key-1',
    account: 'a***@example.test',
    sessionId: null,
    client: 'web',
    start: null,
    ipAddress: VISITOR,
    countryCode: 'EG',
    userAgent: 'Mozilla/5.0 Chrome/140.0',
    os: 'Windows 11',
    browser: 'Chrome 140',
    ...overrides,
  };
}
