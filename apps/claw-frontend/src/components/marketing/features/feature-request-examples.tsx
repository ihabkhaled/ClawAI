import { ComparisonSection } from '@/components/marketing/compare/comparison-section';
import {
  FEATURE_REQUEST_EXAMPLES_ID,
  FILE_REQUEST_EXAMPLES,
} from '@/constants/files-from-chat.constants';
import { Locale } from '@/enums/locale.enum';
import type { FeatureRequestExamplesProps } from '@/types/features-component.types';
import { getDirection, getHtmlLanguage } from '@/utilities/locale.utility';

/**
 * Real short requests, each in its own language and direction, with what was attached and what comes
 * back in the visitor's language. A list rather than a table: it needs no sideways scroll on a phone.
 */
export function FeatureRequestExamples({ copy }: FeatureRequestExamplesProps): React.ReactElement {
  return (
    <ComparisonSection id={FEATURE_REQUEST_EXAMPLES_ID} title={copy.heading}>
      <p className="editorial-comparison__body">{copy.intro}</p>
      <ul className="editorial-comparison__list sm:grid-cols-2">
        {Object.values(Locale).map((locale) => (
          <li key={locale} className="editorial-comparison__list-item">
            <strong>
              <q lang={getHtmlLanguage(locale)} dir={getDirection(locale)}>
                {FILE_REQUEST_EXAMPLES[locale]}
              </q>
            </strong>
            <span>
              {copy.givenLabel}: {copy.outcomes[locale].given}
            </span>
            <span>
              {copy.madeLabel}: {copy.outcomes[locale].made}
            </span>
          </li>
        ))}
      </ul>
      <p className="editorial-comparison__note mt-6">{copy.note}</p>
    </ComparisonSection>
  );
}
