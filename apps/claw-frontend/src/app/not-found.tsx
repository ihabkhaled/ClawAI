import type { Metadata } from 'next';
import Link from 'next/link';

import { CopyrightNotice } from '@/components/common/copyright-notice';
import { buttonVariants } from '@/components/ui/button-variants';
import { loadRequestDictionary } from '@/lib/i18n/request-dictionary';
import { getTranslation } from '@/lib/i18n/translations';
import { localisePath } from '@/utilities/locale.utility';

// Root not-found.tsx renders outside every route group layout, so it reads the
// locale the proxy put on the request, the same way the root layout does. It
// imports submodules directly: the `@/lib/i18n` barrel also re-exports 'use
// client' files, which crash a server build ("e.createContext is not a function").
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function NotFound(): Promise<React.ReactElement> {
  const { locale } = await loadRequestDictionary();
  const title = getTranslation(locale, 'marketing.notFound.title');
  const description = getTranslation(locale, 'marketing.notFound.description');
  const backHome = getTranslation(locale, 'marketing.notFound.backHome');

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-foreground text-3xl font-bold">{title}</h1>
      <p className="text-muted-foreground max-w-md">{description}</p>
      {/* Real Server Component — see hero-section.tsx for why buttonVariants()
       * is used instead of <Button asChild>. */}
      <Link href={localisePath('/', locale)} className={buttonVariants({})}>
        {backHome}
      </Link>
      <CopyrightNotice />
    </div>
  );
}
