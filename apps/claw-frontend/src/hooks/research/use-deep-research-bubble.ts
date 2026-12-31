import { useDeepResearchCancel } from '@/hooks/research/use-deep-research-cancel';
import { useDeepResearchJob } from '@/hooks/research/use-deep-research-job';
import { useDeepResearchStop } from '@/hooks/research/use-deep-research-stop';
import { useDeepResearchSummarize } from '@/hooks/research/use-deep-research-summarize';
import type { UseDeepResearchBubbleReturn } from '@/types/deep-research-chat.types';

/** Everything the chat's Deep research message needs: the job, Cancel, Stop writing and Summarize. */
export function useDeepResearchBubble(
  jobId: string,
  threadId: string,
  messageId: string,
): UseDeepResearchBubbleReturn {
  const job = useDeepResearchJob(jobId, threadId);
  const cancel = useDeepResearchCancel(jobId, job.job?.money);
  const stop = useDeepResearchStop(jobId, threadId, messageId);
  const summary = useDeepResearchSummarize(threadId, messageId);
  return { ...job, cancel, stop, summary };
}
