import { Clapperboard } from 'lucide-react';

import { useTranslation } from '@/lib/i18n';
import type { VideoProjectView } from '@/types/video-project.types';

export function VideoProjectHeader({ project }: { project: VideoProjectView }): React.ReactElement {
  const { t } = useTranslation();
  return (
    <header className="flex items-start gap-2">
      <Clapperboard className="text-muted-foreground mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 dir="auto" className="text-sm font-medium break-words">
          {project.title ?? t('videoProject.fallbackTitle')}
        </h3>
        <p className="text-muted-foreground text-xs break-words">
          {t(`videoProject.kind.${project.kind}`)} · {t('videoProject.madeByAi')}
        </p>
      </div>
      <span
        className="bg-muted shrink-0 rounded-full px-2 py-0.5 text-xs"
        data-testid="video-project-status"
      >
        {t(`videoProject.status.${project.status}`)}
      </span>
    </header>
  );
}
