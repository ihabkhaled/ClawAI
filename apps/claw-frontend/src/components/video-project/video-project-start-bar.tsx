import { Play } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectPartProps } from '@/types/video-project.types';
import { getVideoProjectPriceLine } from '@/utilities/video-project.utility';

export function VideoProjectStartBar({
  project,
  actions,
  isBusy,
}: VideoProjectPartProps): React.ReactElement {
  const { t, locale } = useTranslation();
  const priceLine = getVideoProjectPriceLine(project.price, locale);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-col" data-testid="video-project-price">
        <span className="text-muted-foreground text-xs">{t('videoProject.price.label')}</span>
        <span className="text-sm font-medium">
          {priceLine.key === null
            ? priceLine.amount
            : t(priceLine.key, { price: priceLine.amount ?? '' })}
        </span>
      </div>
      <Button type="button" size="sm" disabled={isBusy} onClick={actions.onStart}>
        <Play className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />
        {t('videoProject.actions.start')}
      </Button>
    </div>
  );
}
