import { DeepResearchProgressCard } from '@/components/research/deep/chat/deep-research-progress-card';
import { DeepResearchReportCard } from '@/components/research/deep/chat/deep-research-report-card';
import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import { useDeepResearchBubble } from '@/hooks/research/use-deep-research-bubble';
import type { DeepResearchBubbleProps } from '@/types/deep-research-chat.types';

/**
 * The chat's Deep research message: a progress card while the job runs, then the report header above
 * the message text. The job id is stored on the message, so it survives a reload and opens on any device.
 */
export function DeepResearchBubble({
  jobId,
  message,
}: DeepResearchBubbleProps): React.ReactElement {
  const view = useDeepResearchBubble(jobId, message.threadId, message.id);
  const status = view.job?.status;
  const hasReport =
    status === DeepResearchChatStatus.COMPLETED ||
    status === DeepResearchChatStatus.COMPLETED_PARTIAL;
  if (hasReport) {
    return (
      <DeepResearchReportCard
        job={view.job}
        onSummarize={view.summary.summarize}
        isSummarizing={view.summary.isSummarizing}
      />
    );
  }
  return (
    <DeepResearchProgressCard
      job={view.job}
      isLoading={view.isLoading}
      isError={view.isError}
      onCancel={view.cancel.cancel}
      cancelOpen={view.cancel.open}
      onCancelOpenChange={view.cancel.setOpen}
      isCancelling={view.cancel.isCancelling}
      onStop={view.stop.stop}
      isStopping={view.stop.isStopping}
    />
  );
}
