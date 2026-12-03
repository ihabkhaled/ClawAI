'use client';

import { DirectionProvider } from '@radix-ui/react-direction';

import { useLocale } from '@/hooks/use-locale';

/**
 * Tells every Radix control (tabs, select, dropdown menu, toast) which way the language reads.
 * Without it they stamp `dir="ltr"` on their own box, whatever `<html dir>` says: in Arabic and
 * Persian the tab panels were not mirrored, dates came out scrambled and the switch knob left its
 * track.
 */
export function LocaleDirectionProvider({ children }: React.PropsWithChildren): React.ReactElement {
  const { dir } = useLocale();

  return <DirectionProvider dir={`${dir}`}>{children}</DirectionProvider>;
}
