import { describe, expect, it } from 'vitest';
import { detectUnexpectedAdminAccess } from '../admin-route-access.detector';
import { parseNginxAccessLine } from '../../parsers/nginx-access-log.parser';

const config = {
  adminRoutePrefixes: ['/api/v1/admin', '/api/v1/users'],
  adminRouteExemptPrefixes: ['/api/v1/users/me'],
};

function accessLine(path: string, status: number): ReturnType<typeof parseNginxAccessLine> {
  const line = `203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET ${path} HTTP/1.1" ${status} 1 "-" "curl/8.0" crawler= verdict=none`;
  return parseNginxAccessLine(line);
}

describe('detectUnexpectedAdminAccess', () => {
  it('returns null for a non-admin route', () => {
    expect(detectUnexpectedAdminAccess(accessLine('/api/v1/health', 403)!, config)).toBeNull();
  });

  it('returns null for an authorized (200) admin-route hit', () => {
    expect(detectUnexpectedAdminAccess(accessLine('/api/v1/admin/stats', 200)!, config)).toBeNull();
  });

  it('flags a 403 on an admin route as suspicious', () => {
    const finding = detectUnexpectedAdminAccess(accessLine('/api/v1/admin/stats', 403)!, config);
    expect(finding).not.toBeNull();
    expect(finding?.severity).toBe('suspicious');
    expect(finding?.kind).toBe('unexpected-admin-access');
  });

  it('flags a 401 on an admin route as suspicious', () => {
    const finding = detectUnexpectedAdminAccess(accessLine('/api/v1/users', 401)!, config);
    expect(finding).not.toBeNull();
  });

  it('ignores a 401 on a route every signed-in user owns (a signed-out browser, not an attack)', () => {
    expect(
      detectUnexpectedAdminAccess(accessLine('/api/v1/users/me/heartbeat', 401)!, config),
    ).toBeNull();
    expect(
      detectUnexpectedAdminAccess(accessLine('/api/v1/users/other', 403)!, config),
    ).not.toBeNull();
  });

  it('keeps flagging a 403 under an exempt prefix', () => {
    expect(
      detectUnexpectedAdminAccess(accessLine('/api/v1/users/me/heartbeat', 403)!, config),
    ).not.toBeNull();
  });

  it('exempts only on a segment boundary', () => {
    expect(
      detectUnexpectedAdminAccess(accessLine('/api/v1/users/medical', 401)!, config),
    ).not.toBeNull();
  });

  it('never exempts a path with dot segments, doubled or encoded slashes', () => {
    for (const path of [
      '/api/v1/users/me/../admin',
      '/api/v1/users/me/%2e%2e/admin',
      '/api/v1/users/me%2f..%2fadmin',
      '/api/v1/users/me//x',
    ]) {
      expect(detectUnexpectedAdminAccess(accessLine(path, 401)!, config)).not.toBeNull();
    }
  });

  it('exempts a plain path with a query string', () => {
    expect(
      detectUnexpectedAdminAccess(accessLine('/api/v1/users/me/heartbeat?x=1', 401)!, config),
    ).toBeNull();
  });
});
