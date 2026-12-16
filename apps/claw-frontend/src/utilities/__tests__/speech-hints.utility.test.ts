import { describe, expect, it } from 'vitest';

import { buildSttContext, resolveSttLanguageHint } from '@/utilities/speech-hints.utility';

describe('resolveSttLanguageHint', () => {
  it('prefers the browser variant of the interface language', () => {
    expect(resolveSttLanguageHint('ar', ['en-US', 'ar-EG'])).toBe('ar-EG');
    expect(resolveSttLanguageHint('es', ['es-MX'])).toBe('es-MX');
  });

  it('falls back to the interface language', () => {
    expect(resolveSttLanguageHint('fr', ['en-GB'])).toBe('fr');
  });

  it('names another preferred language under an English interface', () => {
    expect(resolveSttLanguageHint('en', ['ar-SA', 'en'])).toBe('ar-SA');
  });

  it('sends nothing for an English browser, so no wrong language is forced', () => {
    expect(resolveSttLanguageHint('en', ['en-US', 'ar-EG'])).toBeUndefined();
    expect(resolveSttLanguageHint('en', [])).toBeUndefined();
  });

  it('skips a tag longer than the server accepts', () => {
    expect(resolveSttLanguageHint('ar', [`ar-${'x'.repeat(40)}`])).toBe('ar');
  });
});

describe('buildSttContext', () => {
  it('keeps the newest words first and drops empty messages', () => {
    expect(buildSttContext([{ content: ' newest ' }, { content: '' }, { content: 'older' }])).toBe(
      'newest\nolder',
    );
  });

  it('is absent for an empty thread and never longer than the wire limit', () => {
    expect(buildSttContext([])).toBeUndefined();
    expect(buildSttContext([{ content: 'a'.repeat(5000) }])).toHaveLength(2400);
  });
});
