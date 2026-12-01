import { Eye } from 'lucide-react';

import { MODEL_SEES_IMAGES_LABEL_KEY } from '@/constants/model-capability-badge.constants';
import { useTranslation } from '@/lib/i18n/use-translation';

/**
 * An eye and the words "Sees images", shown under a model's name wherever a person has to know who
 * reads images before picking. Words, not an icon alone; it wraps instead of clipping.
 */
export function ModelSeesImagesLabel(): React.ReactElement {
  const { t } = useTranslation();
  return (
    <span
      className="text-muted-foreground touch:text-xs inline-flex max-w-full items-center gap-1 text-start text-[11px] leading-4 font-normal whitespace-normal"
      data-testid="model-sees-images"
    >
      <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{t(MODEL_SEES_IMAGES_LABEL_KEY)}</span>
    </span>
  );
}
