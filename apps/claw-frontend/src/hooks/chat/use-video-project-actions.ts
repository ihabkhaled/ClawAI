import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { queryKeys } from '@/repositories/shared/query-keys';
import { videoProjectRepository } from '@/repositories/video-project/video-project.repository';
import type { VideoProjectWire } from '@/types/video-project-api.types';
import type { UseVideoProjectActionsResult } from '@/types/video-project.types';
import { logger } from '@/utilities/logger.utility';
import { readVideoProjectActionFailure } from '@/utilities/video-project-wire.utility';

/**
 * Start, Stop, Retry and Retry-one-shot of one card. Each answer is the project as it now stands and
 * replaces the cache, so the card changes at once and polling resumes for a queued project. A failed
 * write re-reads the project (a Start on an expired quote then shows the new price) and the card says
 * the request did not go through; nothing is retried by itself, because Start spends money. Retry and
 * Retry-one-shot answer a NEW draft with its own id (VIDEO-API.md): its answer is cached under that id and
 * `onFollow` tells the card to show the new project, so its Start button starts the right one.
 */
export function useVideoProjectActions(
  projectId: string,
  onFollow: (newProjectId: string) => void,
): UseVideoProjectActionsResult {
  const queryClient = useQueryClient();
  const key = queryKeys.videoProjects.detail(projectId);
  const shared = {
    onSuccess: (wire: VideoProjectWire): void => {
      queryClient.setQueryData(queryKeys.videoProjects.detail(wire.id), wire);
      if (wire.id !== projectId) {
        onFollow(wire.id);
      }
    },
    onError: (): void => {
      logger.warn({
        component: 'chat',
        action: 'video-project-action-failed',
        message: 'A video project request failed',
        details: { projectId },
      });
      void queryClient.invalidateQueries({ queryKey: key });
    },
  };
  const start = useMutation({
    mutationFn: () => videoProjectRepository.start(projectId),
    ...shared,
  });
  const stop = useMutation({ mutationFn: () => videoProjectRepository.stop(projectId), ...shared });
  const retry = useMutation({
    mutationFn: () => videoProjectRepository.retry(projectId),
    ...shared,
  });
  const retryShot = useMutation({
    mutationFn: (shotId: string) => videoProjectRepository.retryShot(projectId, shotId),
    ...shared,
  });
  const failed = [start, stop, retry, retryShot].find((mutation) => mutation.isError);
  const { mutate: onStart } = start;
  const { mutate: onStop } = stop;
  const { mutate: onRetry } = retry;
  const { mutate: onRetryShot } = retryShot;
  const actions = useMemo(
    () => ({
      onStart: (): void => onStart(),
      onStop: (): void => onStop(),
      onRetry: (): void => onRetry(),
      onRetryShot: (shotId: string): void => onRetryShot(shotId),
    }),
    [onStart, onStop, onRetry, onRetryShot],
  );
  return {
    actions,
    isBusy: start.isPending || stop.isPending || retry.isPending || retryShot.isPending,
    actionFailure: failed === undefined ? null : readVideoProjectActionFailure(failed.error),
  };
}
