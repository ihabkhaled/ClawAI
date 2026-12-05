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
