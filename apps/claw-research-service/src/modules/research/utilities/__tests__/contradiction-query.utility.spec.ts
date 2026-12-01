import { describe, expect, it } from 'vitest';

import { withContradictionQuery } from '../contradiction-query.utility';

const base = {
  primary: 'is it true that the Great Wall of China is visible from space',
  languages: ['en'],
  expansions: ['great wall china astronaut', 'great wall visibility orbit'],
  cap: 5,
  depth: 3,
};

describe('withContradictionQuery', () => {
  it('fills a free expansion slot with a counter-evidence query', () => {
    const planned = withContradictionQuery(base);
    expect(planned).toHaveLength(3);
    expect(planned.slice(0, 2)).toEqual(base.expansions);
    expect(planned[2]).toBe('great wall china visible space fact check');
  });

  it('replaces the last expansion at depth 3 and above, never exceeding the budget', () => {
    const planned = withContradictionQuery({ ...base, cap: 2 });
    expect(planned).toEqual([
      'great wall china astronaut',
      'great wall china visible space fact check',
    ]);
  });

  it('keeps the planned queries below depth 3 when no slot is free', () => {
    expect(withContradictionQuery({ ...base, depth: 1 })).toEqual(base.expansions);
    expect(withContradictionQuery({ ...base, cap: 2, depth: 2 })).toEqual(base.expansions);
  });

  it('uses the language of the question', () => {
    const planned = withContradictionQuery({
      ...base,
      primary: 'هل صحيح أن شرب الماء الساخن مع الليمون يحرق الدهون',
      languages: ['ar'],
      expansions: [],
    });
    expect(planned[0]).toMatch(/حقيقة أم شائعة$/u);
  });

  it('adds nothing for a question with too few topic words', () => {
    expect(withContradictionQuery({ ...base, primary: 'is it true', expansions: [] })).toEqual([]);
  });

  it('does not add a second copy of a query already planned', () => {
    const planned = withContradictionQuery({
      ...base,
      expansions: ['great wall china visible space fact check'],
    });
    expect(planned).toEqual(['great wall china visible space fact check']);
  });
});
