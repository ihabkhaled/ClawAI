import { usePathname } from 'next/navigation';

import { stripLocaleFromPathname } from '@/utilities/locale.utility';

/**
 * The current path without its language. `usePathname()` reports `/ar/research/governance` while
 * every route constant, sidebar entry and breadcrumb is written without the language, so a raw
 * comparison never matches in the browser (tests that mock a bare path hide it).
 */
export function useAppPathname(): string {
  return stripLocaleFromPathname(usePathname() ?? '/');
}
