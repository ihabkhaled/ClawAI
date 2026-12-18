import { headers } from 'next/headers';
import Link from 'next/link';

import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import { EditorialPageShell } from '@/components/marketing/shared/editorial-page-shell';
import { EditorialSectionNav } from '@/components/marketing/shared/editorial-section-nav';
import {
  DEEP_RESEARCH_FEATURES_PATH,
  READING_THE_WEB_SECTION_IDS,
} from '@/constants/deep-research-marketing.constants';
import { LOCALE_REQUEST_HEADER } from '@/constants/locale-routing.constants';
import {
  PUBLIC_CONTACT_EMAIL,
  PUBLIC_REMOVAL_REQUEST_EMAIL_HREF,
} from '@/constants/public-contact.constants';
import { DEFAULT_LOCALE } from '@/lib/i18n/i18n.constants';
import { getReadingTheWebContent } from '@/utilities/deep-research-marketing-content.utility';
import { isSupportedLocale, localisePath } from '@/utilities/locale.utility';

/**
 * "How we read the web": the reader's name, robots.txt, what it reads and how a site owner or a
 * person asks us to stop. Every line is true of the research reader today (research-service
 * identifies as ClawAI-ResearchBot, reads robots.txt before a page, reads one link a user hands it).
 * The removal section is the last one and carries the company's own public contact address with a fixed subject, never a second address.
 */
export async function ReadingTheWebPage(): Promise<React.ReactElement> {
  const requestHeaders = await headers();
  const requestedLocale = requestHeaders.get(LOCALE_REQUEST_HEADER);
  const locale = isSupportedLocale(requestedLocale) ? requestedLocale : DEFAULT_LOCALE;
  const content = getReadingTheWebContent(locale);
  const sections = content.sections.map((section, index) => ({
    id: READING_THE_WEB_SECTION_IDS[index] ?? `section-${String(index)}`,
    ...section,
  }));

  return (
    <EditorialPageShell
      eyebrow={content.eyebrow}
      title={content.title}
      summary={content.intro}
      sectionNavigation={
        <EditorialSectionNav
          label={content.sectionNavLabel}
          items={sections.map((section) => ({ id: section.id, label: section.title }))}
        />
      }
    >
      <div className="editorial-comparison">
        {sections.map((section, index) => (
          <ComparisonSection key={section.id} id={section.id} title={section.title}>
            <p className="editorial-comparison__body">{section.body}</p>
            {index === sections.length - 1 ? (
              <p className="editorial-comparison__body">
                {content.contactLabel}{' '}
                <a
                  className="editorial-comparison__card-link"
                  href={PUBLIC_REMOVAL_REQUEST_EMAIL_HREF}
                >
                  <bdi>{PUBLIC_CONTACT_EMAIL}</bdi>
                </a>
              </p>
            ) : null}
          </ComparisonSection>
        ))}
        <div className="editorial-comparison__cta-actions">
          <Link
            className="editorial-comparison__card-link"
            href={localisePath(DEEP_RESEARCH_FEATURES_PATH, locale)}
          >
            {content.featuresCta}
          </Link>
        </div>
      </div>
    </EditorialPageShell>
  );
}
