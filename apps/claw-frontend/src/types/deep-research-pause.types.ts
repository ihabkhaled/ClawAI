import type { DeepResearchMoneyView } from '@claw/shared-types';

import type { DeepResearchPause } from '@/types/deep-research.types';

/** What the pause controls read of a job; the chat card's and the job page's shapes both fit. */
export type DeepResearchPauseJob = {
  id: string;
  status: string;
  queriesUsed: number;
  cancelRequested?: boolean;
  pause?: DeepResearchPause | null;
  money?: DeepResearchMoneyView | null;
};

export type DeepResearchPauseControlsProps = {
  job: DeepResearchPauseJob;
};

export type DeepResearchTopUpBody = {
  pauseId: string;
  revision: number;
  addMicroUsd: number;
  /** The whole budget the person agreed to. */
  expectedTotalMicroUsd: number;
};

export type DeepResearchFinishBody = {
  pauseId?: string;
  revision?: number;
};

/** The one paused decision the server asks for now. */
export type DeepResearchBudgetQuestion = {
  pauseId: string;
  revision: number;
  limitMicroUsd: number;
  /** Null: nothing can be added (credit, a daily limit or the largest budget). */
  topUp: { minMicroUsd: number; maxMicroUsd: number } | null;
};

export type UseDeepResearchPauseReturn = {
  /** Null when the job does not wait for a decision about money. */
  question: DeepResearchBudgetQuestion | null;
  /** True while the added money is being taken. */
  isExtending: boolean;
  canFinish: boolean;
  amount: string;
  setAmount: (value: string) => void;
  /** The typed amount when it is inside the range, else null. */
  addMicroUsd: number | null;
  addBudget: () => void;
  isAdding: boolean;
  finishOpen: boolean;
  setFinishOpen: (open: boolean) => void;
  finish: () => void;
  isFinishing: boolean;
};
