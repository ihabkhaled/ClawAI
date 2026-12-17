import { useCallback } from 'react';

import { useTranslation } from '@/lib/i18n';
import { researchCatalogTranslations } from '@/lib/i18n/locales/research-catalog';
import type { ResearchCatalogTranslation } from '@/types/research-catalog-i18n.types';
import type { ResearchCatalogTextParams } from '@/types/research-catalog.types';
import { fillResearchCatalogText } from '@/utilities/research-catalog.utility';

/** The catalogue admin text for the current language (per-feature file, not the big dictionaries). */
export function useResearchCatalogText(): {
  text: ResearchCatalogTranslation;
  fill: (template: string, params: ResearchCatalogTextParams) => string;
} {
  const { locale } = useTranslation();
  const fill = useCallback(
    (template: string, params: ResearchCatalogTextParams) =>
      fillResearchCatalogText(template, params),
    [],
  );
  return { text: researchCatalogTranslations[locale], fill };
}
