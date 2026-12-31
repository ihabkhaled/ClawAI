import { describe, expect, it } from 'vitest';

import { ja } from '@/lib/i18n/locales/ja';

// A label that opens with a particle is the tail of a sentence, not a menu name.
const FRAGMENT = /^[のをにがはでとへ]/;

describe('Japanese navigation labels', () => {
  it.each([
    ['nav', ja.nav],
    ['marketing.header', ja.marketing.header],
  ])('has no sentence fragment in %s', (_name, labels) => {
    const fragments = Object.entries(labels).filter(
      ([, value]) => typeof value === 'string' && FRAGMENT.test(value),
    );

    expect(fragments).toEqual([]);
  });
});
