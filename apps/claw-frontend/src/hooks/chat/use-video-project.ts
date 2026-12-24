import { useState } from 'react';

import { useAuthenticatedVideo } from '@/hooks/chat/use-authenticated-video';
import { useVideoProjectActions } from '@/hooks/chat/use-video-project-actions';
import { useVideoProjectQuery } from '@/hooks/chat/use-video-project-query';
import type { UseVideoProjectParams, UseVideoProjectResult } from '@/types/video-project.types';

/**
 * Everything one video card needs: the project (polled, bounded), its actions, and the finished video and
 * captions as blob URLs fetched with the user's token. A finished project whose file cannot be fetched
 * leaves `videoSrc` null and the card says so; it never shows a player with nothing in it. A retry makes a
 * new draft: the card follows its id from then on.
 */
export function useVideoProject({ projectId }: UseVideoProjectParams): UseVideoProjectResult {
  const [followedId, setFollowedId] = useState(projectId);
  const { read, isLoading, readFailure, refresh } = useVideoProjectQuery(followedId);
  const { actions, isBusy, actionFailure } = useVideoProjectActions(followedId, setFollowedId);
  const video = useAuthenticatedVideo(read?.videoPath);
  const captions = useAuthenticatedVideo(read?.captionsPath);
  return {
    project: read?.view ?? null,
    isLoading,
    readFailure,
    refresh,
    actionFailure,
    isBusy,
    videoSrc: video.blobUrl,
    captionsSrc: captions.blobUrl,
    isVideoPending: read?.videoPath !== undefined && video.blobUrl === null && !video.failed,
    actions,
  };
}
