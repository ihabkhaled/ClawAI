import Link from 'next/link';

import { getFeatureCapabilityPath } from '@/constants/features-cluster.constants';
import type { FeaturePageTeaserProps } from '@/types/features-component.types';
import { getFeatureCapabilityContent } from '@/utilities/features-cluster.utility';
import { localisePath } from '@/utilities/locale.utility';

/**
 * The band that leads from the homepage and pricing to one capability page, using that page's own
 * title and summary. Server components only: it reads the 13-language page copy, which must not
 * reach the client bundle (rules/47).
 */
export function FeaturePageTeaser({
  locale,
  capability,
}: FeaturePageTeaserProps): React.ReactElement {
  const content = getFeatureCapabilityContent(locale, capability);
  const headingId = `feature-teaser-${capability}`;

  return (
    <section
      aria-labelledby={headingId}
      className="border-border bg-card mx-auto my-10 w-full max-w-5xl rounded-xl border p-6 sm:p-8"
    >
      <p className="text-primary text-xs font-semibold tracking-wide uppercase">
        {content.eyebrow}
      </p>
      <h2 id={headingId} className="text-foreground mt-2 text-2xl font-bold">
        <Link
          href={localisePath(getFeatureCapabilityPath(capability), locale)}
          className="inline-block min-h-11 underline underline-offset-4"
        >
          {content.title}
        </Link>
      </h2>
      <p className="text-muted-foreground mt-3">{content.summary}</p>
    </section>
  );
}
