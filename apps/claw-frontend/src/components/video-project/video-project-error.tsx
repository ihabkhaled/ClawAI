import { RefreshCw, XCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { VideoProjectRefund } from '@/components/video-project/video-project-refund';
import { VideoProjectStatus } from '@/enums/video-project.enum';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectPartProps } from '@/types/video-project.types';
import {
  canRetryVideoProject,
  getVideoProjectErrorTextKeys,
} from '@/utilities/video-project.utility';

export function VideoProjectError({
  project,
  actions,
  isBusy,
}: VideoProjectPartProps): React.ReactElement {
  const { t } = useTranslation();
  const isCancelled = project.status === VideoProjectStatus.CANCELLED;
  const { titleKey, hintKey } = getVideoProjectErrorTextKeys(project.errorCode);
  return (
    <div role={isCancelled ? 'status' : 'alert'} data-testid="video-project-error">
      <div className="flex items-start gap-2">
        {isCancelled ? null : (
          <XCircle className="text-destructive mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium break-words">
            {isCancelled ? t('videoProject.status.cancelled') : t(titleKey)}
          </span>
          {isCancelled ? null : (
            <span className="text-muted-foreground text-xs break-words">{t(hintKey)}</span>
          )}
        </div>
      </div>
      {project.refund ? <VideoProjectRefund refund={project.refund} /> : null}
      {canRetryVideoProject(project) ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-3"
          disabled={isBusy}
          onClick={actions.onRetry}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('videoProject.actions.retry')}
        </Button>
      ) : null}
    </div>
  );
}
