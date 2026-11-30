import { ProductFeature } from '@claw/shared-types';
import { useQuery } from '@tanstack/react-query';

import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useThreadChangeRequestForm } from '@/hooks/threads/use-thread-change-request-form';
import { useThreadChangeRequestHighlight } from '@/hooks/threads/use-thread-change-request-highlight';
import { useThreadChangeRequestResolve } from '@/hooks/threads/use-thread-change-request-resolve';
import { threadPublicationsRepository } from '@/repositories/threads/thread-publications.repository';
import type {
  ThreadChangeRequestsController,
  ThreadChangeRequestsProps,
} from '@/types/thread-publication.types';

/** Reader suggestions for one publication, with the owner's answers and the decision mutation. */
export function useThreadChangeRequests({
  publicationId,
  revisionSource,
  onRevisionStarted,
  onEditMyself,
}: ThreadChangeRequestsProps): ThreadChangeRequestsController {
  const form = useThreadChangeRequestForm(revisionSource);
  const requests = useQuery({
    queryKey: ['thread-publications', publicationId, 'change-requests'],
    queryFn: () => threadPublicationsRepository.listChangeRequests(publicationId),
    enabled: publicationId !== '',
  });
  const resolve = useThreadChangeRequestResolve({
    publicationId,
    revisionSource,
    form,
    onRevisionStarted,
    onEditMyself: (requestId) => {
      const suggestion = requests.data?.find((request) => request.id === requestId)?.suggestion;
      onEditMyself?.({ id: requestId, suggestion: suggestion ?? '' });
    },
  });
  const highlightedId = useThreadChangeRequestHighlight(
    (requests.data ?? []).map((request) => request.id),
  );

  const access = useFeatureAccess(ProductFeature.THREAD_GENERATION);

  return {
    canStartRevision: access.canCreate,
    requests,
    resolve,
    form,
    highlightedId,
    chooseAcceptance: (requestId) => {
      form.chooseAcceptance(requestId);
      resolve.reset();
    },
    beginAcceptance: (requestId) => {
      form.beginAcceptance(requestId);
      resolve.reset();
    },
    cancelAcceptance: () => {
      form.cancelAcceptance();
      resolve.reset();
    },
  };
}
