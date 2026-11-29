import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useHighlightHistory } from '@/hooks/highlights/use-highlight-history';
import { useHighlightJobDelete } from '@/hooks/highlights/use-highlight-job-delete';
import { useTranslation } from '@/lib/i18n';
import type { UseHighlightsPageResult } from '@/types/highlight.types';

/** Controller for /highlights. Own jobs are listed even when new work is blocked. */
export function useHighlightsPage(): UseHighlightsPageResult {
  const { t, locale } = useTranslation();
  const config = useHighlightConfig();
  const history = useHighlightHistory();
  const deletion = useHighlightJobDelete(t);

  return {
    t,
    locale,
    config,
    history,
    deletion,
    canCreate: config.config?.featureAvailable === true && config.config.planAllowed,
  };
}
