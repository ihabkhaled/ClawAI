import type { StoredWindowRow } from '../../types/log-window.types';
import { toLogWindowResponse } from '../log-window.utility';

// Built at run time so no secret-shaped literal sits in the repository.
const marker = 'Z9'.repeat(20);
const at = new Date('2026-12-29T10:00:01Z');
const userId = 'cm1abcdefghij0123456789ab';
const head = '2026-12-29 10:00:00.000 UTC [7] ';

const stored = (fields: Partial<StoredWindowRow>): StoredWindowRow => ({
  at,
  serviceName: 'auth-service',
  level: 'ERROR',
  message: 'x',
  ...fields,
});
const rowFor = (fields: Partial<StoredWindowRow>): Record<string, unknown> => ({
  ...toLogWindowResponse([stored(fields)]).rows[0],
});
const base = { time: at.toISOString(), service: 'auth-service', level: 'ERROR' };

describe('window allowlist', () => {
  it.each([
    `{ cookie: { sid: '${marker}' } }`,
    `headers [["cookie","sid=${marker}"],["authorization","${marker}"]]`,
    `GET /x?jwt=${marker}&sessionId=${marker}`,
    `{"a":{"b":{"password":{"value":"${marker}"}}}}`,
    `redis://u:p/w?#"${marker}@redis:6379`,
    `your OTP is: ${marker}`,
    `use ${marker} as your one-time password`,
    `SELECT $$${marker}$$`,
  ])('never returns any part of the line %s', (message) => {
    for (const serviceName of ['auth-service', 'nginx', 'pg-auth']) {
      for (const line of [message, `${head}STATEMENT:  ${message}`]) {
        expect(JSON.stringify(rowFor({ serviceName, message: line }))).not.toContain(marker);
      }
    }
  });

  it('returns every safe part of a structured row', () => {
    expect(
      rowFor({
        statusCode: 401,
        method: 'post',
        route: '/api/v1/auth/login',
        requestId: '0123456789abcdef0123456789abcdef',
        userId,
        username: 'jane.doe',
        email: 'jane@example.com',
        ip: '203.0.113.9',
        errorCode: 'INVALID_CREDENTIALS',
        message: `login failed ${marker}`,
      }),
    ).toEqual({
      ...base,
      status: 401,
      method: 'POST',
      route: '/api/v1/auth/login',
      requestId: '0123456789abcdef0123456789abcdef',
      userId,
      username: 'jane.doe',
      email: 'jane@example.com',
      ip: '203.0.113.9',
      code: 'INVALID_CREDENTIALS',
    });
  });

  it('omits every field whose shape is not recognised', () => {
    const bad = `eyJ.${marker} x`;
    expect(
      rowFor({
        level: bad,
        statusCode: 99_999,
        method: bad,
        route: `https://u:${marker}@host/a`,
        requestId: bad,
        userId: bad,
        username: bad,
        email: bad,
        ip: bad,
        errorCode: marker,
      }),
    ).toEqual({ ...base, level: 'UNKNOWN' });
  });

  it.each([
    [`/users/${userId}?jwt=${marker}`, '/users/:id'],
    [`/files/${marker}/download#${marker}`, '/files/:id/download'],
    ['/auth/reset-password/abcdefgh', '/auth/reset-password/:id'],
    ['/invite/abc/accept', '/invite/:id/:id'],
    ['/a/jane@example.com;sessionId=1', '/a/:id'],
  ])('reduces the route %s', (route, expected) => {
    expect(rowFor({ route })['route']).toBe(expected);
  });

  it('takes a known error code from the line, never other text', () => {
    expect(rowFor({ message: `connect ECONNREFUSED ${marker}` })['code']).toBe('ECONNREFUSED');
  });

  it.each([
    [
      `LOG:  statement: SELECT * FROM "public"."users" u JOIN orders o ON 1 WHERE n='${marker}'`,
      'SELECT',
      ['public.users', 'orders'],
    ],
    [`STATEMENT:  INSERT INTO users (n) VALUES ($$from ${marker}$$)`, 'INSERT', ['users']],
    [`LOG:  duration: 1.5 ms  execute <unnamed>: UPDATE users SET a=$1`, 'UPDATE', ['users']],
    [`STATEMENT:  DELETE FROM t WHERE a=E'\\' from ${marker}'`, 'DELETE', ['t']],
    [`STATEMENT:  SELECT 'a'' from ${marker}' /* from ${marker} */ FROM t`, 'SELECT', []],
  ])('returns only the statement shape of %s', (entry, verb, tables) => {
    const row = rowFor({ serviceName: 'pg-auth', message: `${head}${entry}` });
    expect(row['statement']).toEqual({ verb, tables });
    expect(JSON.stringify(row)).not.toContain(marker);
  });

  it.each([`STATEMENT:  SELECT * FROM ${marker}`, `${head}ERROR:  duplicate key from ${marker}`])(
    'has no statement shape for %s',
    (message) => {
      expect(rowFor({ serviceName: 'pg-auth', message })['statement']).toBeUndefined();
    },
  );

  it('caps the rows and the bytes', () => {
    const long = stored({
      route: `/${'abcdefgh/'.repeat(100)}`,
      email: `${'a'.repeat(60)}@example.com`,
    });
    const many = toLogWindowResponse(Array.from({ length: 201 }, () => long));
    expect(many.truncated).toBe(true);
    expect(many.rows.length).toBeLessThanOrEqual(200);
    expect(Buffer.byteLength(JSON.stringify(many))).toBeLessThan(129 * 1024);
  });
});
