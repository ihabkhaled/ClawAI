import { useQuery } from '@tanstack/react-query';

import { VideoProjectStatus } from '@/enums/video-project.enum';
import { queryKeys } from '@/repositories/shared/query-keys';
import { videoProjectRepository } from '@/repositories/video-project/video-project.repository';
import { toVideoProjectRead } from '@/utilities/video-project-wire.utility';
import { isVideoProjectActive } from '@/utilities/video-project.utility';

/**
 * Whether the video of a reply is still being made, read from what the video card already fetched
 * (`enabled: false`: it never asks the server itself). Unknown counts as still planned.
 */
export function useVideoProjectStillPlanned(projectId: string): boolean {
  const { data } = useQuery({
    queryKey: queryKeys.videoProjects.detail(projectId),
    queryFn: () => videoProjectRepository.getById(projectId),
    select: toVideoProjectRead,
    enabled: false,
  });
  const status = data?.view.status;
  return (
    status === undefined ||
    status === VideoProjectStatus.AWAITING_START ||
    isVideoProjectActive(status)
  );
}
