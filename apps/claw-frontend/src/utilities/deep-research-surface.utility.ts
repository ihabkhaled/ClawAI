import type { DeepResearchAcceptedFlag } from '@/types/deep-research-surface.types';

/**
 * The accepted answer a lab may poll and draw. A Deep research start is already handed to the thread page,
 * and a lab's own wait (its three minute backstop) would end long before the report does.
 */
export function withoutDeepResearchStart<T extends DeepResearchAcceptedFlag>(
  answer: T | undefined,
): T | undefined {
  return answer?.deepResearch === true || answer?.fileAnswer === true ? undefined : answer;
}
