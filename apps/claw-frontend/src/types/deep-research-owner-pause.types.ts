import type { DeepResearchMoneyView } from '@claw/shared-types';

import type { DeepResearchPause } from '@/types/deep-research.types';

/** What the owner pause controls read of a job; the job page's and the chat card's shapes both fit. */
export type DeepResearchOwnerPauseJob = {
  id: string;
  status: string;
  queriesUsed: number;
  /** Server-decided: absent while the feature is off or the job may not be paused. */
  canPause?: boolean;
  /** Asked while a worker held the job: it pauses at the end of the current step. */
  pauseRequested?: boolean;
  pause?: DeepResearchPause | null;
  money?: DeepResearchMoneyView | null;
};

/** The pause an answer belongs to, as the job view showed it. */
export type DeepResearchOwnerPauseRef = { pauseId: string; revision: number };

export type DeepResearchOwnerPauseControlsProps = { job: DeepResearchOwnerPauseJob };

export type UseDeepResearchOwnerPauseReturn = {
  /** Null unless the owner paused this job and its pause can be read. */
  ref: DeepResearchOwnerPauseRef | null;
  pause: () => void;
  isPausing: boolean;
  resume: () => void;
  isResuming: boolean;
  finishOpen: boolean;
  setFinishOpen: (open: boolean) => void;
  finish: () => void;
  isFinishing: boolean;
};
