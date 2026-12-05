/**
 * Always-on AI analysis pipeline for the security watchdog service.
 *
 * Subscribes to `shared/event-bus.ts`'s `onWatchdogEvent` for every event with severity
 * `'suspicious'` or `'confirmed-threat'`, runs it through up to 5 configurable model "roles"
 * (`triage`, `deep-analysis`, `false-positive-check`, `impact-assessment`, `remediation-advice`),
 * each with its own primary model and up to 3 fallbacks, and writes one structured finding per
 * event to the `watchdog_findings` Mongo collection. See `pipeline.ts` for the full contract.
 *
 * ## What this module expects from the two subsystems being built in parallel
 *
 * **admin-settings** (owns `watchdog_model_config`): see `role-config.ts`'s
 * `WatchdogModelRoleConfigDocument` for the exact per-role document shape expected
 * (`{ role, primary: ModelRef, fallbacks: ModelRef[], enabled?, updatedAt? }`) and the
 * integration note above `WATCHDOG_MODEL_CONFIG_COLLECTION` for where that collection is assumed
 * to live and what to change if it does not. Until that collection has rows (or is unreachable),
 * `MongoWatchdogModelRoleConfigRepository` falls back to `DEFAULT_WATCHDOG_ROLE_CONFIGS`
 * (Ollama Cloud), so the pipeline is never fully unconfigured.
 *
 * **The model-calling/sandbox side** (whoever wires a real adapter to connector-service, Ollama
 * Cloud, local Ollama/llama.cpp, OpenAI, or another provider): implement `ModelCaller` from
 * `model-caller.ts` — one method, `call(model: ModelRef, request: ModelCallRequest): Promise<string>`,
 * returning the model's raw text completion and throwing on any failure. This module builds the
 * full prompt text (`prompt.ts`) and parses/validates the response (`verdict-schema.ts`) itself,
 * so the adapter's only job is "get this prompt to this model and hand back its raw text,
 * or throw". No real network call is made anywhere in this module's own code or tests —
 * `UnconfiguredModelCaller` is the safe default and always throws, which (via the fail-toward-alert
 * path below) still produces an `alert` finding instead of silence.
 *
 * **auto-action** (consumes `recommendedAction: 'auto-act'` findings): this module writes exactly
 * the `WatchdogFindingDocument` shape already declared in `../auto-action/types.ts` — see
 * `findings-repository.ts`'s `toWatchdogFindingDocument`. `proposedAction` is never populated
 * here (this pipeline does not yet classify a concrete whitelisted action/target from a verdict),
 * which auto-action's own contract already treats as "rejected, not executed" rather than a
 * crash — safe by construction.
 */
import { MongoWatchdogFindingsRepository } from './findings-repository';
import type { ModelCaller } from './model-caller';
import { AiAnalysisPipeline } from './pipeline';
import { MongoWatchdogModelRoleConfigRepository } from './role-config';

export type {
  AiAnalysisFinding,
  ModelAttemptResult,
  ModelRef,
  RoleExecutionResult,
  WatchdogAnalysisRole,
  WatchdogModelRoleConfig,
  WatchdogVerdict,
} from './types';
export type { ModelCallRequest, ModelCaller } from './model-caller';
export { UnconfiguredModelCaller } from './model-caller';
export { buildAnalysisPrompt } from './prompt';
export { meetsSeverityThreshold } from './severity';
export {
  extractFirstJsonObject,
  parseWatchdogVerdict,
  validateWatchdogVerdict,
  WatchdogVerdictParseError,
} from './verdict-schema';
export {
  DEFAULT_WATCHDOG_ROLE_CONFIGS,
  MongoWatchdogModelRoleConfigRepository,
  ROLE_EXECUTION_ORDER,
  StaticWatchdogModelRoleConfigRepository,
  WATCHDOG_MODEL_CONFIG_COLLECTION,
} from './role-config';
export type {
  WatchdogModelConfigCollectionPort,
  WatchdogModelRoleConfigDocument,
  WatchdogModelRoleConfigRepository,
} from './role-config';
export {
  InMemoryWatchdogFindingsRepository,
  MongoWatchdogFindingsRepository,
  toWatchdogFindingDocument,
} from './findings-repository';
export type {
  WatchdogFindingsCollectionPort,
  WatchdogFindingsRepository,
} from './findings-repository';
export { AiAnalysisPipeline } from './pipeline';
export type { AiAnalysisPipelineDependencies } from './pipeline';

/**
 * Wires the real Mongo-backed repositories for production use. `modelCaller` has no safe
 * default and must be supplied by whoever lands the model-calling adapter described above —
 * this throws as soon as it is actually used (via `UnconfiguredModelCaller`'s behavior) rather
 * than silently constructing a pipeline that can never produce a real verdict.
 */
export function createDefaultAiAnalysisPipeline(modelCaller: ModelCaller): AiAnalysisPipeline {
  return new AiAnalysisPipeline({
    modelCaller,
    roleConfigRepository: new MongoWatchdogModelRoleConfigRepository(),
    findingsRepository: new MongoWatchdogFindingsRepository(),
  });
}
