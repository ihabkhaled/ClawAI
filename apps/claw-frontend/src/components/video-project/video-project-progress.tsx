import { Square } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectPartProps } from '@/types/video-project.types';
import {
  getVideoProjectProgressPercent,
  getVideoProjectQueueLine,
} from '@/utilities/video-project.utility';

export function VideoProjectProgress({
  project,
  actions,
  isBusy,
}: VideoProjectPartProps): React.ReactElement {
  const { t } = useTranslation();
  const percent = getVideoProjectProgressPercent(project);
  const queueLine = getVideoProjectQueueLine(project);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-sm break-words" data-testid="video-project-queue">
          {t(queueLine.key, queueLine.params)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={actions.onStop}
        >
          <Square className="h-3.5 w-3.5" aria-hidden="true" />
          {t('videoProject.actions.stop')}
        </Button>
      </div>
      <div
        role="progressbar"
        aria-label={t('videoProject.progress.label')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="bg-secondary h-2 w-full overflow-hidden rounded-full"
      >
        <div
          className="bg-primary h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
