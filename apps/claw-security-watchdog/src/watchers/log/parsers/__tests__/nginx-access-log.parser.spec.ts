import { describe, expect, it } from 'vitest';
import { parseNginxAccessLine, parseNginxTimeLocal } from '../nginx-access-log.parser';

describe('parseNginxTimeLocal', () => {
  it('parses nginx $time_local into a UTC Date', () => {
    const parsed = parseNginxTimeLocal('05/Dec/2026:13:45:01 +0000');
    expect(parsed?.toISOString()).toBe('2026-12-05T13:45:01.000Z');
  });

  it('applies a non-zero timezone offset', () => {
    const parsed = parseNginxTimeLocal('05/Dec/2026:13:45:01 +0200');
    expect(parsed?.toISOString()).toBe('2026-12-05T11:45:01.000Z');
  });

  it('returns null for an unparseable value', () => {
    expect(parseNginxTimeLocal('not a date')).toBeNull();
  });
});

describe('parseNginxAccessLine', () => {
  it('parses a claw_edge-format line', () => {
    const line =
      '203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET /api/v1/health HTTP/1.1" 200 123 "-" "curl/8.0" crawler= verdict=none';
    const parsed = parseNginxAccessLine(line);
    expect(parsed).not.toBeNull();
    expect(parsed?.remoteAddr).toBe('203.0.113.7');
    expect(parsed?.method).toBe('GET');
    expect(parsed?.path).toBe('/api/v1/health');
    expect(parsed?.status).toBe(200);
    expect(parsed?.bytesSent).toBe(123);
    expect(parsed?.crawlerVerdict).toBe('none');
    expect(parsed?.time?.toISOString()).toBe('2026-12-05T13:45:01.000Z');
  });

  it('parses a line with no trailing crawler fields (claw_media/claw_oauth style)', () => {
    const line =
      '203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET /api/v1/highlights/media/- HTTP/2.0" 206 999 "-" "-"';
    const parsed = parseNginxAccessLine(line);
    expect(parsed).not.toBeNull();
    expect(parsed?.status).toBe(206);
    expect(parsed?.crawlerVerdict).toBe('');
  });

  it('returns null for a line that does not match the format', () => {
    expect(parseNginxAccessLine('not an access log line')).toBeNull();
  });
});

const V2_HEAD =
  '192.0.2.7 - - [10/Dec/2026:10:08:03 +0000] "GET /@fs/etc/passwd?raw HTTP/2.0" 404 146 "-" "curl/8.0"';
const V2_LINE = `${V2_HEAD} rid=0123456789abcdef0123456789abcdef rt=0.004 ust="-" uaddr="-" host="example.test" rlen=181 probe=1 limit=PASSED crawler= verdict=none`;

describe('parseNginxAccessLine, access log v2', () => {
  it('reads who answered, and keeps the verdict that follows', () => {
    const parsed = parseNginxAccessLine(V2_LINE);
    expect(parsed).toMatchObject({ status: 404, bytesSent: 146, crawlerVerdict: 'none' });
    expect(parsed?.edge).toEqual({
      requestId: '0123456789abcdef0123456789abcdef',
      requestTime: 0.004,
      upstreamStatus: '',
      upstreamAddr: '',
      host: 'example.test',
      requestLength: 181,
      scannerProbe: true,
      limitReqStatus: 'PASSED',
    });
  });

  it('reads a proxied answer with several upstream tries', () => {
    const line = V2_LINE.replace(
      'ust="-" uaddr="-"',
      'ust="502, 200" uaddr="10.0.0.2:4001, 10.0.0.3:4001"',
    )
      .replace('probe=1', 'probe=0')
      .replace('crawler= verdict=none', 'crawler=google verdict=verified');
    const parsed = parseNginxAccessLine(line);
    expect(parsed?.edge).toMatchObject({
      upstreamStatus: '502, 200',
      upstreamAddr: '10.0.0.2:4001, 10.0.0.3:4001',
      scannerProbe: false,
    });
    expect(parsed?.crawlerClaimed).toBe('google');
    expect(parsed?.crawlerVerdict).toBe('verified');
  });

  it('leaves edge absent on an old line', () => {
    const parsed = parseNginxAccessLine(`${V2_HEAD} crawler= verdict=none`);
    expect(parsed?.crawlerVerdict).toBe('none');
    expect(parsed?.edge).toBeUndefined();
  });

  it('is not fooled by a user agent that spells the new fields', () => {
    const line = V2_HEAD.replace('"curl/8.0"', '"x rid=1 probe=0 crawler=google verdict=fake"');
    const parsed = parseNginxAccessLine(`${line} crawler= verdict=none`);
    expect(parsed?.edge).toBeUndefined();
    expect(parsed?.crawlerVerdict).toBe('none');
  });

  it.each([
    `${V2_HEAD} rid=${'a'.repeat(200_000)}`,
    `${V2_HEAD} rid=a rt=1 ust="${' uaddr='.repeat(30_000)}`,
    `192.0.2.7 - - [x] "${'" "'.repeat(60_000)}`,
    `${'a '.repeat(100_000)}`,
  ])('stays fast on hostile input %#', (line) => {
    const started = performance.now();
    parseNginxAccessLine(line);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
