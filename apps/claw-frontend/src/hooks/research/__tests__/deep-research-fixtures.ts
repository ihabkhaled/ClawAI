import { DeepResearchChatStatus } from '@/enums/deep-research-chat.enum';
import type { DeepResearchChatJob } from '@/types/deep-research-chat.types';

/** One running job as the chat card reads it. */
export const runningChatJob = (over: Partial<DeepResearchChatJob> = {}): DeepResearchChatJob => ({
  id: 'job-1',
  status: DeepResearchChatStatus.RUNNING,
  stage: null,
  queuePosition: null,
  queriesUsed: 3,
  pagesRead: 4,
  sourcesFound: 5,
  createdAt: new Date().toISOString(),
  finishedAt: null,
  threadId: 'thread-1',
  ...over,
});
