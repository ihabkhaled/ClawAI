import { ProductFeature } from '@claw/shared-types';

import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useThreadDeleteAction } from '@/hooks/threads/use-thread-delete-action';
import { useThreadGenerationProgress } from '@/hooks/threads/use-thread-generation-progress';
import { useThreadRecoveryActions } from '@/hooks/threads/use-thread-recovery-actions';
import { useThreadRetryForm } from '@/hooks/threads/use-thread-retry-form';
import type { ThreadProgressPanelController } from '@/types/thread-generation-progress.types';
import {
  isRetryableThreadStatus,
  isTerminalThreadStatus,
} from '@/utilities/thread-generation-progress.utility';

/** Everything the owner progress panel needs, in one controller. */
export function useThreadProgressPanel(publicationId: string): ThreadProgressPanelController {
  const { progress, isLoading, error, pollingPaused, pollingPausedByErrors } =
    useThreadGenerationProgress(publicationId);
  const retry = useThreadRetryForm(publicationId, progress);
  const recovery = useThreadRecoveryActions(publicationId, progress, retry);
  const remove = useThreadDeleteAction(publicationId);
  // Retry and every one-click remedy run models again: new work (ADR-242).
  const access = useFeatureAccess(ProductFeature.THREAD_GENERATION);

  return {
    progress,
    isLoading,
    error,
    pollingPaused,
    pollingPausedByErrors,
    isRunning: progress !== undefined && !isTerminalThreadStatus(progress.status),
    canRetry:
      access.canCreate &&
      progress !== undefined &&
      isRetryableThreadStatus(progress.status) &&
      progress.failure?.retryable !== false,
    retry,
    recovery: access.canCreate ? recovery : { ...recovery, actions: [] },
    remove,
  };
}
