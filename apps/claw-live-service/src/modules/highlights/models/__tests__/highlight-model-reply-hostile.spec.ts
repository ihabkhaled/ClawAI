import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  highlightJsonSlice,
  parseHighlightReply,
} from '../utilities/highlight-model-reply.utility';
import { highlightBase64Bytes } from '../utilities/highlight-model-request.utility';

const SCHEMA = z.object({ a: z.array(z.number()).max(10) });
const MEGABYTE = 1_000_000;
const BUDGET_MS = 500;

const PUMPS: ReadonlyArray<[string, string]> = [
  ['open braces', '{'.repeat(MEGABYTE)],
  ['open brackets', '['.repeat(MEGABYTE)],
  ['braces with no closer inside the cap', '{'.repeat(199_999)],
  ['deep nesting inside the cap', `${'['.repeat(99_999)}${']'.repeat(99_999)}`],
  ['deep objects inside the cap', `${'{"a":'.repeat(30_000)}1${'}'.repeat(30_000)}`],
  ['closers first', `${'}'.repeat(99_999)}${'{'.repeat(99_999)}`],
  ['code fences', '```json\n'.repeat(20_000)],
  ['one long token', `{"a":${'9'.repeat(199_000)}}`],
  ['astral characters', `{"a":"${'\u{1F600}'.repeat(90_000)}"}`],
];

describe('model reply parsing on hostile text', () => {
  it.each(PUMPS)('answers %s within the time budget', (_label, text) => {
    const started = performance.now();
    expect(parseHighlightReply(text, SCHEMA)).toEqual({ ok: false });
    expect(performance.now() - started).toBeLessThan(BUDGET_MS);
  });

  it('reads JSON out of prose and fences, object or array', () => {
    expect(highlightJsonSlice('Sure:\n```json\n{"a":[1]}\n```')).toBe('{"a":[1]}');
    expect(highlightJsonSlice('x [1,{"b":2}] y')).toBe('[1,{"b":2}]');
    expect(highlightJsonSlice('no json } {')).toBeNull();
    expect(parseHighlightReply('{"a":[1,2]}', SCHEMA)).toEqual({ ok: true, value: { a: [1, 2] } });
  });

  it('sizes base64 from its length without decoding it', () => {
    for (const bytes of [1, 2, 3, 4, 307_200]) {
      expect(highlightBase64Bytes(Buffer.alloc(bytes).toString('base64'))).toBe(bytes);
    }
  });
});
