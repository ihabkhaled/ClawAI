import type { StoredWindowRow } from '../../types/log-window.types';
import { toLogWindowResponse } from '../log-window.utility';

const marker = 'Z9'.repeat(20);
const at = new Date('2026-12-29T10:00:01Z');
const rid = '0123456789abcdef0123456789abcdef';
const base = { time: at.toISOString(), service: 'nginx', level: 'INFO' };

const rowFor = (
  message: string,
  fields: Partial<StoredWindowRow> = {},
): Record<string, unknown> => ({
  ...toLogWindowResponse([{ at, serviceName: 'nginx', level: 'INFO', message, ...fields }]).rows[0],
});
const edge = (request: string, status = 401, ip = '203.0.113.9', user = '-'): string =>
  `${ip} - ${user} [29/Dec/2026:10:00:01 +0000] "${request}" ${String(status)} 153 ` +
  `"https://claw.local/?t=${marker}" "curl/8 ${marker}" rid=${rid} rt=0.002 ust="401" ` +
  `uaddr="10.0.0.5:4001" host="claw.local" rlen=300 probe=0 limit=PASSED crawler= verdict=none`;

describe('nginx access lines', () => {
  it('returns method, masked path, status, IP and request ID', () => {
    expect(rowFor(edge(`POST /api/v1/auth/login?password=${marker} HTTP/1.1`))).toEqual({
      ...base,
      method: 'POST',
      route: '/api/v1/auth/login',
      status: 401,
      ip: '203.0.113.9',
      requestId: rid,
    });
  });

  it.each([
    [`GET /api/v1/auth/reset-password/${marker} HTTP/1.1`, '/api/v1/auth/reset-password/:id'],
    [`GET /files/${marker}#x HTTP/2.0`, '/files/:id'],
    [String.raw`GET /a/\x22${marker} HTTP/1.1`, '/a/:id'],
    [`GET /.env?${marker} HTTP/1.1`, '/:id'],
  ])('masks the path of %s', (request, route) => {
    const row = rowFor(edge(request));
    expect(row['route']).toBe(route);
    expect(JSON.stringify(row)).not.toContain(marker);
  });

  it.each([
    String.raw`\x16\x03\x01\x02\x00`,
    '-',
    `GET http://evil.example/${marker} HTTP/1.1`,
    `${marker} / HTTP/1.1`,
  ])('keeps status and IP for the junk request %s', (request) => {
    const row = rowFor(edge(request, 400));
    expect(row).toMatchObject({ status: 400, ip: '203.0.113.9' });
    expect(JSON.stringify(row)).not.toContain(marker);
  });

  it('is not fooled by a user name that imitates the line', () => {
    const user = String.raw`x [1] \x22GET /fake\x22 200 rid=ffffffffffffffffffffffffffffffff`;
    expect(rowFor(edge('DELETE /api/v1/users HTTP/1.1', 403, '2001:db8::7', user))).toMatchObject({
      method: 'DELETE',
      route: '/api/v1/users',
      status: 403,
      ip: '2001:db8::7',
      requestId: rid,
    });
  });

  it('keeps what it can of a line clipped by a very long URL', () => {
    const line = edge(`GET /api/v1/files/${'A'.repeat(9_000)} HTTP/1.1`).slice(0, 4_000);
    expect(rowFor(`${line}…`)).toEqual({
      ...base,
      method: 'GET',
      route: '/api/v1/files/:id',
      ip: '203.0.113.9',
    });
  });

  it('reads a line of the older format without a request ID', () => {
    const line =
      '198.51.100.4 - - [29/Dec/2026:10:00:01 +0000] "GET /health HTTP/1.1" 200 2 "-" "-"';
    expect(rowFor(line)).toEqual({
      ...base,
      method: 'GET',
      route: '/health',
      status: 200,
      ip: '198.51.100.4',
    });
  });

  it.each([
    `2026/12/29 10:00:01 [error] 7#7: *1 client: 203.0.113.9, request: "GET /${marker} HTTP/1.1"`,
    `not-an-ip - - [x] "GET /${marker} HTTP/1.1" 200 `,
    '',
  ])('parses nothing from the non-access line %s', (line) => {
    expect(rowFor(line)).toEqual(base);
  });

  it('reads access lines of nginx only', () => {
    const row = rowFor(edge('GET / HTTP/1.1'), { serviceName: 'auth-service' });
    expect(row).toEqual({ ...base, service: 'auth-service' });
  });
});
