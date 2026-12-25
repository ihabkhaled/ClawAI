import type { ResearchMode } from '../../../common/enums/research-mode.enum';

/** The research a run's first user message asks for. */
export type RuntimeV2ResearchRequest = {
  readonly mode: ResearchMode;
  /** True only when the start asked for a read-only run; nothing else is researched. */
  readonly readOnly: boolean;
  /** Set for a sub-agent run: the thread of the run that started it. */
  readonly parentThreadId?: string;
  readonly providerId?: string;
  readonly fileIds?: readonly string[];
};
