import type { LlmResponse } from '../types/execution.types';
import type { AssembledContext } from '../types/context.types';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { CancelledCallSource } from '../types/ollama-stop.types';
import { estimateTokensFromText } from './token-estimator.utility';
import { nativeMediaTokenEstimate } from './native-audio.utility';

export function estimatePromptTokens(
  contextAssembly: ContextAssemblyManager,
  context: AssembledContext,
): number {
  // Native audio and video are prompt tokens the text estimate cannot see;
  // the hold is sized to cover them, and the charge is still the provider's
  // measured usage.
  return (
    estimateTokensFromText(contextAssembly.buildPromptString(context)) +
    nativeMediaTokenEstimate(context)
  );
}

/**
 * The answer of a buffered call Stop ended: nothing delivered, the prompt billed only when the model had it. A call
 * the model never had is marked `requestNeverSent`, which the chokepoint releases instead of settling.
 */
export function cancelledCall(
  contextAssembly: ContextAssemblyManager,
  call: CancelledCallSource,
  reachedProvider: boolean,
): LlmResponse {
  return {
    content: '',
    provider: call.provider,
    model: call.model,
    inputTokens: reachedProvider ? estimatePromptTokens(contextAssembly, call.context) : 0,
    outputTokens: 0,
    latencyMs: Date.now() - call.startTime,
    finishReason: 'cancelled',
    usedFallback: call.usedFallback,
    ...(reachedProvider ? {} : { requestNeverSent: true }),
  };
}
