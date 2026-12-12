import { ResearchNoticeLine } from '@/components/research/research-notice-line';
import { useTranslation } from '@/lib/i18n';
import type { ResearchRunErrorLineProps } from '@/types/research-notice.types';
import { researchRunErrorText } from '@/utilities/research-run.utility';
import { describeResearchWarning } from '@/utilities/research-warning.utility';

/**
 * Why a research run failed: the sentence for the key the service named, else the stored text.
 * Nothing is drawn for a run that did not fail.
 */
export function ResearchRunErrorLine({
  errorMessage,
  errorMessageKey,
}: ResearchRunErrorLineProps): React.ReactElement | null {
  const { t } = useTranslation();
  const keyed = researchRunErrorText(errorMessageKey, t);
  if (keyed === null && errorMessage === null) {
    return null;
  }
  return (
    <p className="text-destructive text-xs [overflow-wrap:anywhere]">
      {keyed ?? <ResearchNoticeLine {...describeResearchWarning(errorMessage ?? '', t)} />}
    </p>
  );
}
