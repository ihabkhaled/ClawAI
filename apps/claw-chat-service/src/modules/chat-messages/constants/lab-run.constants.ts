import { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import { LLAMACPP_PROVIDER, OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';

/**
 * Cloud models in the routing labs (2026-11-29). Every model call of a lab goes through the chat chokepoint,
 * where it is admitted once more: plan, exposure and published price per target, the token quota with the
 * calls still in flight, and the run's own ceilings.
 */

/** The most model calls one lab run may make, retries, continuations and long-file reading parts included. */
export const LAB_RUN_MAX_MODEL_CALLS = 500;

/** The most tokens (prompt plus output) one lab run may use. A call is admitted only for what is left. */
export const LAB_RUN_MAX_TOKENS = 2_000_000;

/** Ledger contexts only a lab uses. The compare judge and critic use JUDGE, which chat shares: see `isLabCall`. */
export const LAB_LEDGER_CONTEXTS: ReadonlySet<TokenLedgerContext> = new Set([
  TokenLedgerContext.COMPARE,
  TokenLedgerContext.CONSENSUS,
  TokenLedgerContext.ESCALATION_CHAIN,
  TokenLedgerContext.REPAIR,
  TokenLedgerContext.VERIFY,
  TokenLedgerContext.BEST_OF_N,
  TokenLedgerContext.COST_ENSEMBLE,
  TokenLedgerContext.ROLE_PACK,
  TokenLedgerContext.PIPELINE,
  TokenLedgerContext.TASK_DECOMPOSITION,
]);

/** Platform helpers on an admin-assigned model: the user never picked it, so no plan check on it. */
export const LAB_HELPER_SURFACES: ReadonlySet<PaygSurface> = new Set([
  PaygSurface.VISION_HELPER,
  PaygSurface.FILE_GENERATION,
]);

/** The user's own runtimes: free, with no catalog price, and installed-checked by the lab itself. */
export const LAB_LOCAL_PROVIDERS: ReadonlySet<string> = new Set([
  OLLAMA_PROVIDER,
  LLAMACPP_PROVIDER,
]);

export const LAB_RUN_BUDGET_EXHAUSTED_CODE = 'LAB_RUN_BUDGET_EXHAUSTED';
export const LAB_RUN_BUDGET_EXHAUSTED_MESSAGE =
  'This lab run reached its limit of model calls or tokens, so no further model was called.';
export const LAB_RUN_STOPPED_CODE = 'LAB_RUN_STOPPED';
export const LAB_RUN_STOPPED_MESSAGE = 'This lab run was stopped, so no further model was called.';

export const LAB_MODEL_NOT_ALLOWED_CODE = 'MODEL_NOT_ALLOWED_FOR_PLAN';
export const LAB_MODEL_NOT_ALLOWED_MESSAGE = 'The selected model is not available on your plan';
