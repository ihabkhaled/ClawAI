import { AlertTriangle } from 'lucide-react';

import { VideoProjectCard } from '@/components/video-project/video-project-card';
import { useVideoProject } from '@/hooks/chat/use-video-project';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectBubbleProps } from '@/types/video-project.types';

/**
 * The video card inside a chat message (every chat surface mounts it through `MediaGenerationCards`). The
 * project is read from the server by id, so a reload of the thread shows the same card in the same state.
 * Before the first read it says so; when reads keep failing it says the status is unknown and does not spin.
 */
export function VideoProjectBubble({ projectId }: VideoProjectBubbleProps): React.ReactElement {
  const { t } = useTranslation();
  const video = useVideoProject({ projectId });
  if (video.project === null) {
    return (
      <div
        role={video.isStatusUnknown ? 'alert' : 'status'}
        className="border-border text-muted-foreground my-2 flex w-full max-w-full items-center gap-2 rounded-xl border p-3 text-xs break-words"
        data-testid="video-project-pending"
      >
        {video.isStatusUnknown ? (
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : null}
        {video.isStatusUnknown ? t('videoProject.statusUnknown') : t('videoProject.loading')}
      </div>
    );
  }
  return (
    <div className="flex w-full max-w-full flex-col" data-testid="video-project-bubble">
      <VideoProjectCard
        project={video.project}
        actions={video.actions}
        isBusy={video.isBusy}
        videoSrc={video.videoSrc}
        captionsSrc={video.captionsSrc}
        isVideoPending={video.isVideoPending}
      />
      {video.actionFailure !== null ? (
        <p role="alert" className="text-destructive -mt-1 mb-2 text-xs break-words">
          {t(`videoProject.actionFailures.${video.actionFailure}`)}
        </p>
      ) : null}
      {video.isStatusUnknown ? (
        <p role="status" className="text-muted-foreground -mt-1 mb-2 text-xs break-words">
          {t('videoProject.statusUnknown')}
        </p>
      ) : null}
    </div>
  );
}
