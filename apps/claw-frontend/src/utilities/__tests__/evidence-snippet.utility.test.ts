import { describe, expect, it } from 'vitest';

import { previewSnippet } from '@/utilities/evidence-snippet.utility';

describe('previewSnippet', () => {
  it('returns text as it is when no limit is given or it fits', () => {
    expect(previewSnippet('whole text', undefined)).toBe('whole text');
    expect(previewSnippet('12345', 5)).toBe('12345');
  });

  it('cuts at the limit, drops trailing space and adds an ellipsis', () => {
    expect(previewSnippet('one two three', 8)).toBe('one two…');
    expect(previewSnippet('abcdefghij', 4)).toBe('abcd…');
  });

  it('never leaves half of an emoji at the cut', () => {
    const cut = previewSnippet('ab😀cd', 3);

    expect(cut).toBe('ab…');
    expect(cut).not.toMatch(/[\uD800-\uDBFF]…$/u);
  });
});
