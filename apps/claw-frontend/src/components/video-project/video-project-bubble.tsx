import { VideoProjectCard } from '@/components/video-project/video-project-card';
import { VideoProjectReadError } from '@/components/video-project/video-project-read-error';
import { useVideoProject } from '@/hooks/chat/use-video-project';
import { useTranslation } from '@/lib/i18n';
import type { VideoProjectBubbleProps } from '@/types/video-project.types';
import { isVideoProjectActive } from '@/utilities/video-project.utility';

/**
 * The video card inside a chat message (every chat surface mounts it through `MediaGenerationCards`). The
 * project is read from the server by id, so a reload of the thread shows the same card in the same state.
 * Before the first read it says so; when reads keep failing it says why and does not spin. A card that is
 * already final (ready, failed, stopped) says nothing about a later failed read.
 */
export function VideoProjectBubble({ projectId }: VideoProjectBubbleProps): React.ReactElement {
  const { t } = useTranslation();
  const video = useVideoProject({ projectId });
  if (video.project === null) {
    if (video.readFailure !== null) {
      return <VideoProjectReadError failure={video.readFailure} onRefresh={video.refresh} />;
    }
    return (
      <div
        role="status"
        className="border-border text-muted-foreground my-2 flex w-full max-w-full items-center gap-2 rounded-xl border p-3 text-xs break-words"
        data-testid="video-project-pending"
      >
        {t('videoProject.loading')}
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
      {video.readFailure !== null && isVideoProjectActive(video.project.status) ? (
        <VideoProjectReadError failure={video.readFailure} onRefresh={video.refresh} />
      ) : null}
    </div>
  );
}
