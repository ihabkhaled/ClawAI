import { ProductFeature } from '@claw/shared-types';

import { HIGHLIGHT_STUDIO_MARKETING_PATH } from '@/constants/highlight-studio-marketing.constants';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useHighlightHistory } from '@/hooks/highlights/use-highlight-history';
import { useHighlightJobDelete } from '@/hooks/highlights/use-highlight-job-delete';
import { useTranslation } from '@/lib/i18n';
import type { UseHighlightsPageResult } from '@/types/highlight.types';
import { resolveFeaturePageView } from '@/utilities/feature-access.utility';
import { localizeHref } from '@/utilities/locale.utility';

/** Controller for /highlights. Own jobs are listed even when new work is blocked. */
export function useHighlightsPage(): UseHighlightsPageResult {
  const { t, locale } = useTranslation();
  const config = useHighlightConfig();
  const history = useHighlightHistory();
  const deletion = useHighlightJobDelete(t);
  const access = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const view = resolveFeaturePageView(access, {
    isLoading: history.isLoading,
    isError: history.isError,
    count: history.jobs.length,
  });

  return {
    t,
    locale,
    // The public page, in the language of the app: a bare path would answer in English.
    aboutHref: localizeHref(HIGHLIGHT_STUDIO_MARKETING_PATH, locale),
    config,
    history,
    deletion,
    access,
    view,
    canCreate:
      access.canCreate && config.config?.featureAvailable === true && config.config.planAllowed,
  };
}
