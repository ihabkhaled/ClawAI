import { SelectItem } from '@/components/ui/select';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchOffer } from '@/hooks/research/use-deep-research-offer';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchSelectItemProps } from '@/types/deep-research-chat.types';

/** The sixth and last entry of the select dropdown. Absent while the feature is off. */
export function DeepResearchSelectItem({
  enabled,
}: DeepResearchSelectItemProps): React.ReactElement | null {
  const { t } = useTranslation();
  const { entry } = useDeepResearchOffer(enabled);
  if (entry === null) {
    return null;
  }
  return (
    <SelectItem
      value={ResearchMode.DEEP}
      className="text-xs"
      disabled={!entry.selectable}
      title={t('deepResearchChat.mode.tooltip')}
    >
      {t('deepResearchChat.mode.label')}
      <span className="text-muted-foreground block text-[11px]">
        {t(entry.captionKey, entry.captionParams)}
      </span>
    </SelectItem>
  );
}
