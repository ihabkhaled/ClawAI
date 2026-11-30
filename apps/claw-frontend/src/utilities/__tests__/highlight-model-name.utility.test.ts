import { describe, expect, it } from 'vitest';

import { highlightModelName } from '@/utilities/highlight-format.utility';

describe('highlightModelName', () => {
  it('hides the catalog prefix of a model key', () => {
    expect(highlightModelName('models/gemini-3.5-flash-lite')).toBe('gemini-3.5-flash-lite');
  });

  it('leaves a name without the prefix as it is', () => {
    expect(highlightModelName('Gemini 3.5 Flash Lite')).toBe('Gemini 3.5 Flash Lite');
    expect(highlightModelName('meta/llama-4')).toBe('meta/llama-4');
  });

  it('never leaves an empty name', () => {
    expect(highlightModelName('models/')).toBe('models/');
  });
});
