import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ImageMaskRefusalNotice } from '@/components/chat/image-mask-refusal-notice';
import { ar } from '@/lib/i18n/locales/ar';
import { en } from '@/lib/i18n/locales/en';
import { readImageMaskRefusal } from '@/utilities/image-mask-refusal.utility';

const active = vi.hoisted(() => ({ dictionary: {} as unknown }));

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key
        .split('.')
        .reduce<unknown>(
          (node, part) => (node as Record<string, unknown>)[part],
          active.dictionary,
        ) as string,
  }),
}));

describe('a stored content refusal, rendered in English and Arabic', () => {
  it.each([
    ['en', en, 'CONTENT_NOT_ALLOWED', 'contentNotAllowed'],
    ['en', en, 'CONTENT_CHECK_UNAVAILABLE', 'contentCheckUnavailable'],
    ['ar', ar, 'CONTENT_NOT_ALLOWED', 'contentNotAllowed'],
    ['ar', ar, 'CONTENT_CHECK_UNAVAILABLE', 'contentCheckUnavailable'],
  ] as const)('%s shows the title and the text for %s', (_locale, dictionary, wire, key) => {
    active.dictionary = dictionary;
    const code = readImageMaskRefusal({ type: 'image_mask_refusal', maskRefusalCode: wire });
    if (code === null) {
      throw new Error('the stored metadata was not read');
    }

    render(<ImageMaskRefusalNotice code={code} />);

    expect(screen.getByText(dictionary.chat.maskEdit.refusal.title)).toBeVisible();
    expect(screen.getByText(dictionary.chat.maskEdit.refusal[key])).toBeVisible();
  });
});
