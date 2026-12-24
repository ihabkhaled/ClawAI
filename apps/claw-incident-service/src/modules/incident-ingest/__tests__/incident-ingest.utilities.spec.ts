import { IncidentBudgetOutcome } from '../../incidents/enums/incident-decision.enum';
import { isBudgetDecision } from '../utilities/budget-decision.utility';
import {
  chargeableEventCount,
  claimedEventCount,
  isPlausibleObservation,
} from '../utilities/incident-batch.utility';
import { isFreshTimestamp, readRawBody } from '../utilities/incident-ingest-request.utility';
import { parseStrictJson } from '../utilities/strict-json.utility';

const bytes = (text: string): Buffer => Buffer.from(text);

describe('parseStrictJson', () => {
  it('reads ordinary JSON, a BOM-less UTF-8 body and repeated keys in different objects', () => {
    expect(parseStrictJson(bytes('{"a":[{"b":1},{"b":2}],"é":"ü"}'))).toEqual({
      ok: true,
      value: { a: [{ b: 1 }, { b: 2 }], é: 'ü' },
    });
  });

  it.each([
    ['ADV-077: a $ key', '{"$ne":1}'],
    ['ADV-078: a $ key at depth 5', '{"a":{"b":{"c":{"d":{"$gt":1}}}}}'],
    ['ADV-078: an escaped $ key', '{"\\u0024where":1}'],
    ['ADV-079: a dotted key', '{"a.b":1}'],
    ['ADV-080: __proto__', '{"__proto__":{"x":1}}'],
    ['ADV-080: constructor', '{"constructor":{"x":1}}'],
    ['ADV-080: prototype', '{"a":{"prototype":1}}'],
    ['ADV-080: an escaped __proto__', '{"\\u005f_proto__":1}'],
    ['ADV-081: a NUL in a value', '{"a":"x\\u0000y"}'],
    ['ADV-081: a NUL in a key', '{"x\\u0000":1}'],
    ['ADV-082: a lone high surrogate', '{"a":"\\ud800"}'],
    ['ADV-082: a lone low surrogate', '{"a":"\\udc00x"}'],
    ['ADV-093: a duplicate key', '{"a":1,"a":2}'],
    ['ADV-093: a duplicate key spelled with an escape', '{"a":1,"\\u0061":2}'],
    ['ADV-057: depth 7', '{"a":{"b":{"c":{"d":{"e":{"f":{"g":1}}}}}}}'],
    ['ADV-057: 1000 levels of arrays', `${'['.repeat(1000)}${']'.repeat(1000)}`],
    ['text that is not JSON', 'not json'],
    ['an empty body', ''],
    ['a truncated body', '{"a":'],
  ])('refuses %s', (_name, text) => {
    expect(parseStrictJson(bytes(text))).toEqual({ ok: false });
  });

  it('accepts depth 6', () => {
    expect(parseStrictJson(bytes('{"a":{"b":{"c":{"d":{"e":{"f":1}}}}}}')).ok).toBe(true);
  });

  it('ADV-082: refuses bytes that are not UTF-8', () => {
    expect(parseStrictJson(Buffer.from([0x7b, 0x22, 0xff, 0x22, 0x3a, 0x31, 0x7d]))).toEqual({
      ok: false,
    });
    expect(parseStrictJson(Buffer.from([0xc3, 0x28]))).toEqual({ ok: false });
  });

  it('does not treat a $ or a dot inside a value as a key', () => {
    expect(parseStrictJson(bytes('{"a":"$ne a.b __proto__"}')).ok).toBe(true);
  });

  it('keeps a quote and a colon inside a string from being read as a key', () => {
    expect(parseStrictJson(bytes('{"a":"x\\":{\\"$ne\\":1}"}')).ok).toBe(true);
  });

  it('never echoes the body', () => {
    expect(JSON.stringify(parseStrictJson(bytes('{"secret canary":')))).toBe('{"ok":false}');
  });
});

describe('claimedEventCount and chargeableEventCount', () => {
  it('counts the items of events, whatever they are', () => {
    expect(claimedEventCount({ ok: true, value: { events: [0, 0, 0] } })).toBe(3);
    expect(claimedEventCount({ ok: true, value: { events: 'x' } })).toBe(0);
    expect(claimedEventCount({ ok: true, value: [] })).toBe(0);
    expect(claimedEventCount({ ok: true, value: null })).toBe(0);
    expect(claimedEventCount({ ok: false })).toBe(0);
  });

  it('charges at least one event and at most the batch ceiling', () => {
    expect([0, 1, 7, 50, 51, 1_000_000].map(chargeableEventCount)).toEqual([1, 1, 7, 50, 50, 50]);
  });
});

describe('time checks', () => {
  const now = Date.parse('2026-12-23T12:00:00.000Z');

  it('isFreshTimestamp is symmetric around now', () => {
    const seconds = now / 1000;
    expect(isFreshTimestamp(String(seconds - 120), now, 120)).toBe(true);
    expect(isFreshTimestamp(String(seconds + 120), now, 120)).toBe(true);
    expect(isFreshTimestamp(String(seconds - 121), now, 120)).toBe(false);
    expect(isFreshTimestamp(String(seconds + 121), now, 120)).toBe(false);
  });

  it('isPlausibleObservation allows a little future and 30 days of past', () => {
    expect(isPlausibleObservation('2026-12-23T12:01:00.000Z', now, 120)).toBe(true);
    expect(isPlausibleObservation('2026-12-23T12:03:00.000Z', now, 120)).toBe(false);
    expect(isPlausibleObservation('2026-11-24T12:00:00.000Z', now, 120)).toBe(true);
    expect(isPlausibleObservation('2026-11-22T12:00:00.000Z', now, 120)).toBe(false);
    expect(isPlausibleObservation('not a date', now, 120)).toBe(false);
  });
});

describe('readRawBody', () => {
  const request = (body: unknown, encoding?: string) => ({
    userId: 'user-a',
    method: 'POST',
    originalUrl: '/api/v1/incidents/events',
    headers: encoding === undefined ? {} : { 'content-encoding': encoding },
    socketAddress: undefined,
    body,
  });

  it('returns the bytes of an uncompressed body', () => {
    const body = Buffer.from('{}');
    expect(readRawBody(request(body))).toBe(body);
    expect(readRawBody(request(body, 'identity'))).toBe(body);
  });

  it.each(['gzip', 'deflate', 'br', 'zstd', 'gzip, identity'])('refuses %s', (encoding) => {
    expect(readRawBody(request(Buffer.from('{}'), encoding))).toBeNull();
  });

  it.each([undefined, {}, 'text', 7, null])(
    'refuses a body that is not the received bytes: %j',
    (body) => {
      expect(readRawBody(request(body))).toBeNull();
    },
  );
});

describe('isBudgetDecision', () => {
  it('accepts the three shapes a budget may answer with', () => {
    expect(isBudgetDecision({ outcome: IncidentBudgetOutcome.ALLOWED })).toBe(true);
    expect(
      isBudgetDecision({
        outcome: IncidentBudgetOutcome.EXCEEDED,
        retryAfterSeconds: 3,
        scope: 'key',
      }),
    ).toBe(true);
    expect(
      isBudgetDecision({
        outcome: IncidentBudgetOutcome.UNAVAILABLE,
        retryAfterSeconds: 3,
        scope: 'key',
      }),
    ).toBe(true);
  });

  it.each([
    undefined,
    null,
    'ALLOWED',
    1,
    [],
    {},
    { outcome: 'allowed' },
    { outcome: IncidentBudgetOutcome.EXCEEDED },
    { outcome: IncidentBudgetOutcome.EXCEEDED, retryAfterSeconds: '3', scope: 'key' },
    { outcome: IncidentBudgetOutcome.UNAVAILABLE, retryAfterSeconds: 3 },
  ])('refuses %j', (value) => {
    expect(isBudgetDecision(value)).toBe(false);
  });
});
