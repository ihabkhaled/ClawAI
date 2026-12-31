// The 404 body read in English inside an Arabic, right-to-left shell.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import NotFound from '@/app/not-found';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';

vi.mock('@/lib/i18n/request-dictionary', () => ({
  loadRequestDictionary: async () => ({ locale: 'ar' }),
}));
vi.mock('@/components/common/copyright-notice', () => ({ CopyrightNotice: () => null }));

describe('the root 404 page', () => {
  it('is written in the language of the request and links home in it', async () => {
    render(await NotFound());

    expect(screen.getByRole('heading')).toHaveTextContent(
      getTranslation(Locale.AR, 'marketing.notFound.title'),
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', '/ar');
  });
});
