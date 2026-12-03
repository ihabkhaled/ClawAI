import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { Toaster } from '@/components/ui/toaster';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import { showToast } from '@/utilities/toast.utility';

vi.mock('@/lib/i18n', async () => {
  const { getTranslation: translate } = await import('@/lib/i18n/translations');
  const { Locale: Locales } = await import('@/enums/locale.enum');
  return { useTranslation: () => ({ t: (key: string) => translate(Locales.AR, key) }) };
});
vi.mock('@/hooks/layout/use-floating-obstacle-clearance', () => ({
  useFloatingObstacleClearance: () => {},
}));

const arabic = (key: string): string => getTranslation(Locale.AR, key);

// The default title is chosen where no translator exists (showToast is a plain
// utility), so it travels as a key and the toaster puts it in the reader's words.
describe('default toast titles', () => {
  it.each([
    ['error', 'common.error', (): void => showToast.error({ description: 'one' })],
    ['apiError', 'common.error', (): void => showToast.apiError(null, 'two')],
    ['success', 'common.success', (): void => showToast.success({ description: 'three' })],
    ['info', 'common.info', (): void => showToast.info({ description: 'four' })],
    ['warning', 'common.warning', (): void => showToast.warning({ description: 'five' })],
  ])('shows the %s title in the reader language', (_name, key, raise) => {
    const view = render(<Toaster />);

    act(() => {
      raise();
    });

    expect(screen.getAllByText(arabic(key)).length).toBeGreaterThan(0);
    expect(screen.queryByText('Error')).toBeNull();
    expect(screen.queryByText(key)).toBeNull();
    view.unmount();
  });

  it('keeps a title the caller wrote', () => {
    render(<Toaster />);

    act(() => {
      showToast.error({ title: 'Custom title', description: 'six' });
    });

    expect(screen.getByText('Custom title')).toBeDefined();
  });
});
