import { RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectPartProps } from '@/types/video-project.types';
import { isVideoProjectActive } from '@/utilities/video-project.utility';

export function VideoProjectShots({
  project,
  actions,
  isBusy,
}: VideoProjectPartProps): React.ReactElement {
  const { t } = useTranslation();
  const isActive = isVideoProjectActive(project.status);
  return (
    <div className="flex flex-col gap-1.5" data-testid="video-project-shots">
      <h4 className="text-muted-foreground text-xs font-medium">
        {t('videoProject.shots.heading')}
      </h4>
      <ul className="flex flex-col gap-1.5">
        {project.shots.map((shot, index) => {
          const number = index + 1;
          return (
            <li key={shot.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 break-words">
                {t('videoProject.shots.shot', { number })} ·{' '}
                {t(`videoProject.stepStatus.${shot.status}`)}
                {shot.sourceHeight === undefined
                  ? ''
                  : ` · ${t('videoProject.shots.sourceSize', { height: shot.sourceHeight })}`}
                {shot.drawnInstead ? ` · ${t('videoProject.shots.drawnInstead')}` : ''}
              </span>
              {shot.canRetry && !isActive ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  aria-label={t('videoProject.shots.retry', { number })}
                  onClick={() => actions.onRetryShot(shot.id)}
                >
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  {t('videoProject.actions.retry')}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
