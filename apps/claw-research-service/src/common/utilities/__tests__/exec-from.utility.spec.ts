import { describe, expect, it } from 'vitest';

import { execFrom } from '../exec-from.utility';

describe('execFrom', () => {
  it('finds the first match at or after the start', () => {
    const pattern = /ab/g;

    expect(execFrom('ab ab', pattern, 0)?.index).toBe(0);
    expect(execFrom('ab ab', pattern, 1)?.index).toBe(3);
    expect(execFrom('ab ab', pattern, 3)?.index).toBe(3);
  });

  it('returns null when nothing matches from there, and for a start past the end', () => {
    const pattern = /ab/g;

    expect(execFrom('ab', pattern, 1)).toBeNull();
    expect(execFrom('ab', pattern, 99)).toBeNull();
    expect(execFrom('', pattern, 0)).toBeNull();
  });

  it('leaves lastIndex at 0 after a match and after a miss, so a shared pattern is reusable', () => {
    const pattern = /ab/gi;

    execFrom('xx AB', pattern, 0);
    expect(pattern.lastIndex).toBe(0);
    execFrom('xx', pattern, 0);
    expect(pattern.lastIndex).toBe(0);
    expect(execFrom('AB', pattern, 0)?.index).toBe(0);
  });

  it('reads a zero-length lookahead match without moving past it', () => {
    const closer = /<\/p(?=[\t\n\f\r />])/gi;

    expect(execFrom('a</p >', closer, 0)?.index).toBe(1);
    expect(execFrom('a</px>', closer, 0)).toBeNull();
    expect(execFrom('a</p', closer, 0)).toBeNull();
  });
});
