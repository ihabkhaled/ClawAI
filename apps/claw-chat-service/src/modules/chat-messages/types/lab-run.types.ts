import type { LabModelRole } from '../../../common/enums/lab-model-role.enum';

/** One connector model a lab will call. */
export type LabModelTarget = {
  provider: string;
  model: string;
  role: LabModelRole;
};

/** What one lab run has used so far. Shared by every call the run makes (AsyncLocalStorage). */
export type LabRunState = {
  /**
   * False for Compare, Consensus and Escalation: they ran cloud models before the labs did and keep billing a
   * stand-in rate as they always have. Turning this on for them would refuse working models.
   */
  requireOwnPrice: boolean;
  /**
   * When the run started (ISO). Part of the run id its tools use (N7): a deliberate re-run of the same message is a
   * new run, while every lane, tier and step of THIS run keeps one id.
   */
  startedAt: string;
  calls: number;
  spentTokens: number;
  /** Prompt plus output ceiling of the calls still running. */
  heldTokens: number;
  /** Targets already checked for plan, exposure and price in this run. */
  admittedTargets: Set<string>;
  /** One per bound Stop key; any of them answering true ends the run. */
  stopChecks: Array<() => boolean>;
};

export type LabCallAdmissionInput = {
  userId: string;
  target: LabModelTarget;
  /** True for a platform helper call: quota and run ceilings apply, the plan check does not. */
  helper: boolean;
  promptTokens: number;
  requestedMaxOutputTokens: number;
};

/** What one call asks of the shared token quota. An agent call has no lab target or run. */
export type QuotaRoomRequest = Pick<
  LabCallAdmissionInput,
  'userId' | 'promptTokens' | 'requestedMaxOutputTokens'
>;

export type LabCallAdmission = {
  /** Never above the requested figure; lower when the quota or the run has less left. */
  maxOutputTokens: number;
  /**
   * Ends the call's hold on the quota and the run. `usedTokens` is what it really used (0 when it failed).
   * `recorded` is the usage write; the quota hold is kept until it lands, so the next call never misses it.
   * Only the first call counts.
   */
  settle: (usedTokens: number, recorded?: Promise<unknown>) => void;
};
