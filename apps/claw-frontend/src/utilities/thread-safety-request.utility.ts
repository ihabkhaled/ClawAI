import { THREAD_SAFETY_REVIEW_CAP_MICRO_USD } from '@/constants/thread-safety.constants';
import { ThreadSafetyAction } from '@/enums/thread-safety-action.enum';
import type { ThreadSafetyResolutionRequest } from '@/types/thread-publication.types';

export function createThreadSafetyRequest(
  action: ThreadSafetyAction,
): ThreadSafetyResolutionRequest {
  return {
    action,
    ...(action === ThreadSafetyAction.Consent ? { acknowledged: true as const } : {}),
    capMicroUsd: THREAD_SAFETY_REVIEW_CAP_MICRO_USD,
    idempotencyKey: crypto.randomUUID(),
    correlationId: crypto.randomUUID(),
  };
}
