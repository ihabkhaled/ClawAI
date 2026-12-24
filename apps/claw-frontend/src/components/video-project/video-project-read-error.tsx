import { AlertTriangle, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { VideoProjectReadFailure } from '@/enums/video-project.enum';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectReadErrorProps } from '@/types/video-project.types';

/** Why the card could not be read, with Try again unless the video is gone for good. */
export function VideoProjectReadError({
  failure,
  onRefresh,
}: VideoProjectReadErrorProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="border-border text-muted-foreground my-2 flex w-full max-w-full flex-wrap items-center gap-2 rounded-xl border p-3 text-xs break-words"
      data-testid="video-project-read-error"
      data-failure={failure}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{t(`videoProject.readFailures.${failure}`)}</span>
      {failure === VideoProjectReadFailure.GONE ? null : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          className="touch:min-h-11 h-8 gap-1 px-2 text-xs"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('videoProject.actions.retry')}
        </Button>
      )}
    </div>
  );
}
