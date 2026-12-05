import type { WatchdogEvent } from '../shared/event-bus';
import type { ModelRef, RoleExecutionResult, WatchdogAnalysisRole } from './types';

/**
 * Everything one model call needs. `prompt` is already built by `prompt.ts`'s
 * `buildAnalysisPrompt` — a {@link ModelCaller} implementation only has to get it to the model
 * and return the raw text completion; it does not need to know about roles, events or prior
 * results beyond what the prompt already encodes (they are still passed through for a provider
 * adapter that wants to log or branch on them without re-parsing the prompt text).
 */
export interface ModelCallRequest {
  role: WatchdogAnalysisRole;
  event: WatchdogEvent;
  priorRoleResults: readonly RoleExecutionResult[];
  prompt: string;
}

/**
 * The injection seam that makes this whole module testable without a real network call. A real
 * implementation dials whatever this repo already uses to reach a model (Ollama Cloud, local
 * Ollama/llama.cpp, OpenAI, or any other connector) — see the integration note in this file's
 * header comment in `index.ts` for exactly what is expected of that implementation. Tests inject
 * a fake that returns canned text or throws, synchronously or after a delay, with no network
 * involved at all.
 */
export interface ModelCaller {
  /**
   * Returns the model's raw text completion. MUST throw (never return a rejected sentinel value)
   * on any failure — network error, non-2xx response, timeout, provider-side refusal — so the
   * pipeline's fallback chaining (`pipeline.ts`'s `runRole`) can treat every failure mode
   * uniformly.
   */
  call(model: ModelRef, request: ModelCallRequest): Promise<string>;
}

/**
 * Safe default when nothing has wired up a real {@link ModelCaller} yet. Always throws, with a
 * message naming the model that was asked for — this is what makes an unconfigured pipeline fail
 * loudly (and, through `pipeline.ts`'s fail-toward-alert path, still write an `alert` finding)
 * instead of silently doing nothing.
 */
export class UnconfiguredModelCaller implements ModelCaller {
  call(model: ModelRef): Promise<string> {
    throw new Error(
      `No ModelCaller is wired up for ${model.provider}/${model.model}. Inject a real implementation (one that calls connector-service, Ollama Cloud, local Ollama/llama.cpp, or another configured provider) before starting AiAnalysisPipeline in production.`,
    );
  }
}
