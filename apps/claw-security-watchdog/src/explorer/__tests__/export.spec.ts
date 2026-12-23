import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@claw/shared-types';
import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { logger } from '../../shared/logger';
import { mdCode, toCsv, toCsvCell } from '../export-format';
import { redactText, redactValue } from '../export-redact';
import { handleExport } from '../export.routes';
import { EXPORT_ROW_CAP } from '../export.constants';
import { fakeEvent, fakeSearchReader } from './support/fake-search-reader';

const live = async (): Promise<{ revoked: boolean; passwordChangeSatisfied: boolean }> => ({
  revoked: false,
  passwordChangeSatisfied: false,
});
const admin = (): string => `Bearer ${signTestAccessToken({ role: UserRole.ADMIN, sub: 'adm-7' })}`;
const now = (): Date => new Date('2026-12-07T09:05:00.000Z');
const run = (query: string, reader = fakeSearchReader()): ReturnType<typeof handleExport> =>
  handleExport(admin(), new URLSearchParams(query), reader, live, now);

beforeEach(() => {
  process.env['JWT_SECRET'] = TEST_JWT_SECRET;
});
afterEach(() => {
  delete process.env['JWT_SECRET'];
  vi.restoreAllMocks();
});

describe('CSV', () => {
  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '\r=1', '\n=1'])(
    'guards the formula start %j',
    (value) => {
      expect(toCsvCell(value)).toBe(`"'${value}"`);
    },
  );

  it.each([
    '\u200B=1+1',
    '\uFEFF=1',
    '\u202E+cmd|calc',
    '\u0000\u00AD@SUM(A1)',
    '\uFF1D1+1',
    '\uFF20SUM(A1)',
    '\uFE631+cmd',
    '\u207A1+cmd',
  ])('guards the formula start hidden in %j', (value) => {
    expect(toCsvCell(value)).toBe(`"'${value}"`);
  });

  it('leaves plain text alone and stays fast on a long hidden run', () => {
    expect(toCsvCell('GET /a=b')).toBe('"GET /a=b"');
    expect(toCsvCell('\u200Bplain')).toBe('"\u200Bplain"');
    const started = Date.now();
    toCsvCell(`${'\u200B'.repeat(200_000)}x`);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('quotes per RFC 4180 and serializes objects and nulls', () => {
    expect(toCsv(['a', 'b'], [{ a: 'x,"y"\r\nz', b: null }, { a: { k: 1 } }])).toBe(
      '"a","b"\r\n"x,""y""\r\nz",""\r\n"{""k"":1}",""\r\n',
    );
  });
});

describe('redaction', () => {
  it.each([
    ['GET /reset?token=abc123&x=1', 'abc123'],
    ['/cb?code=4/0AbC&state=zzz9', '4/0AbC'],
    ['/cb?code=1&state=zzz9', 'zzz9'],
    ['/a?api_key=K123456&b=2', 'K123456'],
    ['/a?access%5Ftoken=qqq111', 'qqq111'],
    ['/a?client_secret=s3cr3t', 's3cr3t'],
    ['login password=hunter2 failed', 'hunter2'],
    ['Authorization: Bearer abcdefghijkl.mnop', 'abcdefghijkl'],
    ['sent header bearer ZYXWVUTSRQPO', 'ZYXWVUTSRQPO'],
    ['cookie: sid=987654321', '987654321'],
    ['mongodb://root:pw12345@mongo:27017/db', 'pw12345'],
    [`x eyJ${'a'.repeat(10)}.${'b'.repeat(10)}.sig y`, 'bbbbbbbbbb'],
  ])('removes the secret from %s', (text, secret) => {
    expect(redactText(text)).not.toContain(secret);
    expect(redactText(text)).toContain('[REDACTED]');
  });

  it('leaves ordinary text alone and stays linear on hostile input', () => {
    const plain = 'GET /search?q=tokens&page=2 from 1.2.3.4 monkey=banana';
    expect(redactText(plain)).toBe(plain);
    const started = Date.now();
    redactText(`${'a'.repeat(100_000)} ${'eyJ'.repeat(2_000)} ${'://a:'.repeat(2_000)}`);
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('walks nested evidence, blanks credential-named keys, keeps state, bounds depth', () => {
    const out = redactValue({
      headers: { Authorization: 'raw-value', state: 'running' },
      list: ['?token=zzz'],
      at: new Date('2026-12-01T00:00:00Z'),
      deep: { a: { b: { c: { d: { e: { f: { g: { h: { i: 1 } } } } } } } } },
    });
    const text = JSON.stringify(out);
    expect(text).not.toContain('raw-value');
    expect(text).not.toContain('zzz');
    expect(text).toContain('"state":"running"');
    expect(text).toContain('2026-12-01T00:00:00.000Z');
    expect(text).toContain('[TRUNCATED]');
    expect(redactValue(new Date('bad'))).toBeNull();
  });
});

describe('markdown escaping', () => {
  it.each([
    '[click](http://evil.test)',
    '<img src=x onerror=alert(1)>',
    '` closes ``` early',
    'line\n## heading',
    '\u202Egnp.exe',
  ])('keeps %j inside one code span', (hostile) => {
    const out = mdCode(hostile);
    const fence = /^`+/.exec(out)?.[0] ?? '';
    expect(fence.length).toBeGreaterThan(0);
    expect(out.endsWith(fence)).toBe(true);
    const inner = out.slice(fence.length, -fence.length);
    expect(inner.match(/`+/g) ?? []).not.toContain(fence);
    expect(out).not.toContain('\n');
    expect(out).not.toContain('\u202E');
  });

  it('names an empty value', () => {
    expect(mdCode(null)).toBe('(none)');
  });
});

describe('export route', () => {
  it('returns a redacted, guarded CSV file with its name, and logs who exported what', async () => {
    const info = vi.spyOn(logger, 'info');
    const reader = fakeSearchReader({
      events: [fakeEvent({ summary: '=HYPERLINK("x")', source: '/a?token=topsecret' })],
    });
    const result = await run('dataset=events&format=csv&q=ssh&page=9&pageSize=1000', reader);
    expect(result.file).toEqual({
      contentType: 'text/csv; charset=utf-8',
      filename: 'watchdog-events-20261207-0905.csv',
      truncated: false,
    });
    expect(String(result.body)).toContain(`"'=HYPERLINK(""x"")"`);
    expect(String(result.body)).not.toContain('topsecret');
    expect(reader.limits).toEqual([EXPORT_ROW_CAP + 1]);
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        adminId: 'adm-7',
        dataset: 'events',
        filters: { q: 'ssh' },
        rowCount: 1,
      }),
      'watchdog export',
    );
  });

  it.each(['events', 'alerts', 'actions', 'history'])(
    'exports %s as csv and json',
    async (dataset) => {
      const csv = await run(`dataset=${dataset}&format=csv`);
      expect(String(csv.body).split('\r\n')[0]).toContain('"id"');
      const json = await run(`dataset=${dataset}&format=json`);
      expect(JSON.parse(String(json.body))).toMatchObject({ dataset, truncated: false });
      expect(json.file?.filename).toBe(`watchdog-${dataset}-20261207-0905.json`);
    },
  );

  it('caps at 10000 rows and says so', async () => {
    const rows = Array.from({ length: EXPORT_ROW_CAP + 1 }, (_, index) =>
      fakeEvent({ id: `e${index}` }),
    );
    const result = await run('dataset=events&format=json', fakeSearchReader({ events: rows }));
    expect(result.file?.truncated).toBe(true);
    expect(JSON.parse(String(result.body))).toMatchObject({
      truncated: true,
      rowCount: EXPORT_ROW_CAP,
    });
  });

  it.each([
    '',
    'dataset=users&format=csv',
    'dataset=events&format=md',
    'dataset=report&format=csv',
    'dataset=events',
    'dataset=events&format=csv&verdict=nope',
    'dataset=report&format=md&from=zzz',
  ])('refuses "%s" with 400 and reads nothing', async (query) => {
    const reader = fakeSearchReader();
    await expect(run(query, reader)).rejects.toMatchObject({ statusCode: 400 });
    expect(reader.calls).toBe(0);
  });

  it('builds the report over the last 7 days by default, in markdown and json', async () => {
    const reader = fakeSearchReader({
      events: [
        fakeEvent({
          summary: '[x](http://evil.test) <script>',
          evidence: { url: '/a?password=pp99' },
        }),
      ],
    });
    const md = await run('dataset=report&format=md', reader);
    expect(reader.reportQuery).toMatchObject({
      from: '2026-11-30T09:05:00.000Z',
      to: '2026-12-07T09:05:00.000Z',
    });
    expect(md.file?.contentType).toBe('text/markdown; charset=utf-8');
    expect(String(md.body)).toContain('- Summary: `[x](http://evil.test) <script>`');
    expect(String(md.body)).toContain('Open alerts (all time): 3');
    expect(String(md.body)).not.toContain('pp99');
    const json = await run('dataset=report&format=json&from=2026-12-01&to=2026-12-02', reader);
    expect(JSON.parse(String(json.body))).toMatchObject({
      from: '2026-12-01T00:00:00.000Z',
      openAlerts: 3,
      truncated: false,
    });
  });

  it('marks a report with more than 10000 incidents as truncated', async () => {
    const rows = Array.from({ length: EXPORT_ROW_CAP + 1 }, () => fakeEvent({}));
    const result = await run('dataset=report&format=md', fakeSearchReader({ events: rows }));
    expect(result.file?.truncated).toBe(true);
    expect(String(result.body)).toContain('The incident list is truncated.');
  });

  it('handles an empty report', async () => {
    const result = await run('dataset=report&format=md', fakeSearchReader({ events: [] }));
    expect(String(result.body)).toContain('## Incidents (0)\n\nNone.');
  });
});
