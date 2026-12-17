import { Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  COMPOSER_PLUS_ITEM_ATTRIBUTE,
  COMPOSER_PLUS_OPTION_CLASS,
} from '@/constants/composer-plus-menu.constants';
import { ResearchMode } from '@/enums/research-mode.enum';
import { useDeepResearchOffer } from '@/hooks/research/use-deep-research-offer';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchPanelOptionProps } from '@/types/deep-research-chat.types';

/** The sixth and last radio of the "+" menu and chip panel. Absent while the feature is off. */
export function DeepResearchPanelOption({
  enabled,
  selected,
  disabled,
  onPick,
}: DeepResearchPanelOptionProps): React.ReactElement | null {
  const { t } = useTranslation();
  const { entry } = useDeepResearchOffer(enabled);
  if (entry === null) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="ghost"
      role="radio"
      aria-checked={selected}
      disabled={disabled || !entry.selectable}
      onClick={() => onPick(ResearchMode.DEEP)}
      className={COMPOSER_PLUS_OPTION_CLASS}
      data-testid="deep-research-option"
      {...{ [COMPOSER_PLUS_ITEM_ATTRIBUTE]: '' }}
    >
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm leading-tight font-medium">
          {t('deepResearchChat.mode.label')}
        </span>
        <span className="text-muted-foreground text-xs leading-snug">
          {t(entry.captionKey, entry.captionParams)}
        </span>
      </span>
      {selected ? <Check className="text-primary size-4 shrink-0" aria-hidden="true" /> : null}
    </Button>
  );
}
