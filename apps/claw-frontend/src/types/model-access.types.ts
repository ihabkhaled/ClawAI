import type { CostClass } from '@/enums/router-models.enum';
import type { JudgeModelOption } from '@/types/chat.types';

// The plan-access check for the model picker (POST /chat-messages/model-access).
export type ModelAccessRequestEntry = {
  provider: string;
  model: string;
};

export type ModelAccessEntry = ModelAccessRequestEntry & {
  /** May the signed-in user choose this model as the primary? */
  allowed: boolean;
  /** true: the plan's credit cannot pay for it (ADR-350), so it is not listed. */
  hidden?: boolean;
  /** Price band. Absent: show no mark. */
  costClass?: CostClass;
  /** false: spends PAYG credit or exceeds the free-allowance price limit. Absent: do not dim. */
  coveredByAllowance?: boolean;
};

/** One model a picker may show, as the plan check takes it. */
export type PlanAccessPair = { provider: string; modelKey: string };

export type UseAvailableModelsOptions = {
  /** A local-only conversation: only the models on this server. */
  localOnly?: boolean;
};

export type UseThreadLocalScopeResult = {
  isLocalOnly: boolean;
  judgeOptions: (options: JudgeModelOption[]) => JudgeModelOption[];
};

/** What the picker needs to mark and dim one model. Both fields optional. */
export type ModelCostInfo = {
  costClass?: CostClass;
  coveredByAllowance?: boolean;
};
