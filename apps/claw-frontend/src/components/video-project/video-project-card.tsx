import { VideoProjectError } from '@/components/video-project/video-project-error';
import { VideoProjectHeader } from '@/components/video-project/video-project-header';
import { VideoProjectNoticeLine } from '@/components/video-project/video-project-notice-line';
import { VideoProjectPlayer } from '@/components/video-project/video-project-player';
import { VideoProjectProgress } from '@/components/video-project/video-project-progress';
import { VideoProjectShots } from '@/components/video-project/video-project-shots';
import { VideoProjectStartBar } from '@/components/video-project/video-project-start-bar';
import { VideoProjectSteps } from '@/components/video-project/video-project-steps';
import { VideoProjectStatus } from '@/enums/video-project.enum';
import type { VideoProjectCardProps } from '@/types/video-project.types';
import { isVideoProjectActive } from '@/utilities/video-project.utility';

/**
 * The card for a video the chat is making: price and Start first, then steps with progress and
 * the place in the queue, then the player with captions and Download. Presentational: the caller
 * owns the data and every action.
 */
export function VideoProjectCard({
  project,
  actions,
  isBusy = false,
  videoSrc = null,
  captionsSrc = null,
  isVideoPending = false,
}: VideoProjectCardProps): React.ReactElement {
  const isActive = isVideoProjectActive(project.status);
  const isDone = project.status === VideoProjectStatus.COMPLETED;
  const isStopped =
    project.status === VideoProjectStatus.FAILED || project.status === VideoProjectStatus.CANCELLED;

  return (
    <section
      className="border-border my-2 flex w-full max-w-full flex-col gap-3 rounded-xl border p-3"
      data-testid="video-project-card"
    >
      <VideoProjectHeader project={project} />
      {project.notice ? <VideoProjectNoticeLine notice={project.notice} /> : null}
      {project.status === VideoProjectStatus.AWAITING_START ? (
        <VideoProjectStartBar project={project} actions={actions} isBusy={isBusy} />
      ) : null}
      {isActive ? (
        <VideoProjectProgress project={project} actions={actions} isBusy={isBusy} />
      ) : null}
      {isStopped ? <VideoProjectError project={project} actions={actions} isBusy={isBusy} /> : null}
      {isDone ? (
        <VideoProjectPlayer
          project={project}
          videoSrc={videoSrc}
          captionsSrc={captionsSrc}
          isPending={isVideoPending}
        />
      ) : null}
      {project.status !== VideoProjectStatus.AWAITING_START && project.steps.length > 0 ? (
        <VideoProjectSteps steps={project.steps} />
      ) : null}
      {project.shots.length > 0 && project.status !== VideoProjectStatus.AWAITING_START ? (
        <VideoProjectShots project={project} actions={actions} isBusy={isBusy} />
      ) : null}
    </section>
  );
}
