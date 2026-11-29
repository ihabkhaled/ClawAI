import { describe, expect, it } from 'vitest';

import { toKeywordQuery } from '../keyword-query.utility';

describe('toKeywordQuery', () => {
  it('cuts a question-shaped query to its first keywords (measured: the full text matched nothing)', () => {
    expect(toKeywordQuery('Rust vs Go backend services 2026 community opinions benchmarks')).toBe(
      'Rust Go backend services',
    );
  });

  it('keeps the characters code names use and drops trailing punctuation', () => {
    expect(toKeywordQuery('How do C++ and C# compare to node.js async-await?')).toBe(
      'C++ C# node.js async-await',
    );
  });

  it('keeps non-Latin words and honours the term limit', () => {
    expect(toKeywordQuery('الصيام المتقطع وأمراض القلب والشرايين اليوم', 3)).toBe(
      'الصيام المتقطع وأمراض',
    );
  });

  it('keeps the query as it was when nothing but filler remains', () => {
    expect(toKeywordQuery('what is the best')).toBe('what is the best');
    expect(toKeywordQuery('2026')).toBe('2026');
  });

  it('drops only the dots and dashes that end a word', () => {
    expect(toKeywordQuery('node.js. vue-- a.-b.- 2026.')).toBe('node.js vue a.-b');
  });

  // 2026-11-29: the old /[.-]+$/u trim took 11 s on a word with 200,000 dots inside it.
  it('reads a word of 200,000 dots and dashes in under 500 ms', () => {
    const started = performance.now();
    expect(toKeywordQuery(`rust a${'.-'.repeat(100_000)}b`)).toMatch(/^rust a\.-/u);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
