import { useCallback } from 'react';

import { useTranslation } from '@/lib/i18n';
import { researchCatalogToolsTranslations } from '@/lib/i18n/locales/research-catalog-tools';
import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';
import type { ResearchCatalogTextParams } from '@/types/research-catalog.types';
import { fillResearchCatalogText } from '@/utilities/research-catalog.utility';

/** The catalogue tools text (import, whole-catalogue probe, reading blocks) for the current language. */
export function useResearchCatalogToolsText(): {
  text: ResearchCatalogToolsTranslation;
  fill: (template: string, params: ResearchCatalogTextParams) => string;
} {
  const { locale } = useTranslation();
  const fill = useCallback(
    (template: string, params: ResearchCatalogTextParams) =>
      fillResearchCatalogText(template, params),
    [],
  );
  return { text: researchCatalogToolsTranslations[locale], fill };
}
