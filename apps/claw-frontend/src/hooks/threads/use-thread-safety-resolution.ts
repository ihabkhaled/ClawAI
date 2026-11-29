import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type { ThreadSafetyAction } from '@/enums/thread-safety-action.enum';
import { useTranslation } from '@/lib/i18n';
import { threadPublicationsRepository } from '@/repositories/threads/thread-publications.repository';
import { createThreadSafetyRequest } from '@/utilities/thread-safety-request.utility';

/** The owner hides the flagged details, or confirms they are public and keeps them. */
export function useThreadSafetyResolution(publicationId: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [acknowledged, setAcknowledged] = useState(false);
  const resolve = useMutation({
    mutationFn: (action: ThreadSafetyAction) =>
      threadPublicationsRepository.resolveSafety(publicationId, createThreadSafetyRequest(action)),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['thread-publications', 'mine'] });
      await queryClient.invalidateQueries({
        queryKey: ['thread-publications', publicationId, 'generation-state'],
      });
    },
  });
  return { t, acknowledged, setAcknowledged, resolve };
}
