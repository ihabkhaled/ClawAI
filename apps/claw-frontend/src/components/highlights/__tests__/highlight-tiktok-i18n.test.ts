import { describe, expect, it } from 'vitest';

import { Locale } from '@/enums/locale.enum';
import { getDictionary } from '@/lib/i18n/translations';

type Node = Record<string, unknown>;

/** Every TikTok string of one locale, keyed by its path, with its sorted `{name}` holes. */
function holes(node: Node, path: string, found: Record<string, string>): Record<string, string> {
  for (const [key, value] of Object.entries(node)) {
    const next = `${path}.${key}`;
    if (typeof value === 'string') {
      found[next] = (value.match(/\{\w+\}/gu) ?? []).toSorted().join(',');
    } else {
      holes(value as Node, next, found);
    }
  }
  return found;
}

function tiktokHoles(locale: Locale): Record<string, string> {
  const { highlights } = getDictionary(locale);
  return holes(
    {
      tiktok: highlights.tiktok,
      tiktokPrivacy: highlights.tiktokPrivacy,
      tiktokStatus: highlights.tiktokStatus,
    },
    'highlights',
    {},
  );
}

describe('TikTok strings', () => {
  it.each(Object.values(Locale))('%s keeps the English keys and holes', (locale) => {
    expect(tiktokHoles(locale)).toEqual(tiktokHoles(Locale.EN));
  });
});
