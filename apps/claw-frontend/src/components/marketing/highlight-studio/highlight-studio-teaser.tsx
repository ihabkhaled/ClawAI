import Link from 'next/link';

import { buttonVariants } from '@/components/ui/button';
import { HIGHLIGHT_STUDIO_MARKETING_PATH } from '@/constants/highlight-studio-marketing.constants';
import type { HighlightStudioTeaserProps } from '@/types/highlight-studio-marketing.types';
import { getHighlightStudioMarketingContent } from '@/utilities/highlight-studio-marketing-content.utility';
import { localisePath } from '@/utilities/locale.utility';

/**
 * The band that leads to the Highlight Studio page, on the homepage, the features hub, the pricing
 * page and the Live & Video Intelligence page. Server components only: it reads the 13-language page
 * copy, which must not reach the client bundle (rules/47).
 */
export function HighlightStudioTeaser({ locale }: HighlightStudioTeaserProps): React.ReactElement {
  const content = getHighlightStudioMarketingContent(locale);

  return (
    <section
      aria-labelledby="highlight-studio-teaser"
      className="border-border bg-card mx-auto my-10 w-full max-w-5xl rounded-xl border p-6 sm:p-8"
    >
      <p className="text-primary text-xs font-semibold tracking-wide uppercase">
        {content.eyebrow}
      </p>
      <h2 id="highlight-studio-teaser" className="text-foreground mt-2 text-2xl font-bold">
        {content.title}
      </h2>
      <p className="text-muted-foreground mt-3">{content.teaserBody}</p>
      <p className="text-muted-foreground mt-2 text-sm">{content.launchNote}</p>
      <Link
        href={localisePath(HIGHLIGHT_STUDIO_MARKETING_PATH, locale)}
        className={buttonVariants({
          variant: 'outline',
          className: 'mt-5 h-auto min-h-11 whitespace-normal',
        })}
      >
        {content.teaserCta}
      </Link>
    </section>
  );
}
