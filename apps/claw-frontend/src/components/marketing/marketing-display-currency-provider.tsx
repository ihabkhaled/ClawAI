'use client';

import { DisplayCurrencyProvider } from '@/lib/display-currency/display-currency-context';
import type { DisplayCurrencyProviderProps } from '@/types/display-currency.types';

/**
 * The public pages' own client entry for the currency provider. When the public and the portal server layouts both
 * name the provider itself, a public page is told to load the portal layout's script chunks with it. The context is
 * the same one, so prices read the same on both sides.
 */
export function MarketingDisplayCurrencyProvider(
  props: DisplayCurrencyProviderProps,
): React.ReactNode {
  return <DisplayCurrencyProvider {...props} />;
}
