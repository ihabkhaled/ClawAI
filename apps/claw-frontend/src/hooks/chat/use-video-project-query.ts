import { useQuery } from '@tanstack/react-query';

import {
  VIDEO_PROJECT_MAX_POLLS,
  VIDEO_PROJECT_POLL_INTERVAL_MS,
  VIDEO_PROJECT_READ_RETRIES,
  VIDEO_PROJECT_STALE_MS,
} from '@/constants/video-project.constants';
import { VideoProjectReadFailure } from '@/enums/video-project.enum';
import { queryKeys } from '@/repositories/shared/query-keys';
import { videoProjectRepository } from '@/repositories/video-project/video-project.repository';
import type { VideoProjectRead } from '@/types/video-project-api.types';
import {
  getVideoProjectPollDelay,
  toVideoProjectRead,
} from '@/utilities/video-project-wire.utility';
import { resolveVideoProjectReadFailure } from '@/utilities/video-project.utility';

/**
 * One video project's progress. Read again every few seconds while it is queued or running, at most
 * `VIDEO_PROJECT_MAX_POLLS` times, and never after a read has failed past its retries: the card then shows
 * what failed (temporary, switched off, gone) instead of spinning.
 */
export function useVideoProjectQuery(projectId: string): {
  read: VideoProjectRead | null;
  isLoading: boolean;
  readFailure: VideoProjectReadFailure | null;
  refresh: () => void;
} {
  const query = useQuery({
    queryKey: queryKeys.videoProjects.detail(projectId),
    queryFn: () => videoProjectRepository.getById(projectId),
    select: toVideoProjectRead,
    // "Switched off" and "gone" are answers, not glitches: asking again at once cannot change them.
    retry: (failures, error) =>
      failures < VIDEO_PROJECT_READ_RETRIES &&
      resolveVideoProjectReadFailure(error) === VideoProjectReadFailure.TEMPORARY,
    staleTime: VIDEO_PROJECT_STALE_MS,
    refetchInterval: ({ state }) =>
      getVideoProjectPollDelay({
        status: state.data === undefined ? undefined : toVideoProjectRead(state.data).view.status,
        polls: state.dataUpdateCount,
        hasReadFailed: state.status === 'error',
        intervalMs: VIDEO_PROJECT_POLL_INTERVAL_MS,
        maxPolls: VIDEO_PROJECT_MAX_POLLS,
      }),
  });
  return {
    read: query.data ?? null,
    isLoading: query.isPending,
    readFailure: query.isError ? resolveVideoProjectReadFailure(query.error) : null,
    refresh: () => {
      void query.refetch();
    },
  };
}
