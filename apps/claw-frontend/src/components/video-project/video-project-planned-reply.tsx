'use client';

import { useVideoProjectStillPlanned } from '@/hooks/chat/use-video-project-still-planned';
import type { VideoProjectPlannedReplyProps } from '@/types/video-project.types';

/**
 * "Your video is planned. Check the card below." is true only until the video stops being made. Once the
 * card says ready, failed or stopped, the line is left out; any other reply passes through unchanged.
 */
export function VideoProjectPlannedReply({
  projectId,
  children,
}: VideoProjectPlannedReplyProps): React.ReactNode {
  return projectId === null ? (
    children
  ) : (
    <VideoProjectPlannedLine projectId={projectId}>{children}</VideoProjectPlannedLine>
  );
}

function VideoProjectPlannedLine({
  projectId,
  children,
}: VideoProjectPlannedReplyProps & { projectId: string }): React.ReactNode {
  return useVideoProjectStillPlanned(projectId) ? children : null;
}
