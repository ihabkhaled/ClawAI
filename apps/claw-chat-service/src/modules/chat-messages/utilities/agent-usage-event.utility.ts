import type { MessageCompletedPayload, RoutingMode } from '@claw/shared-types';

import { AGENT_USAGE_EVENT_CONTEXT } from '../constants/client-surface.constants';
import type { LlmResponse } from '../types/execution.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { currentClientKind } from './client-surface.utility';

/**
 * The `message.completed` of one coding-agent model call, for audit usage and
 * tracing. It is the zero-retention shape: no `content` and no `userContent`,
 * ever, whatever the run's retention setting, so memory-service extracts
 * nothing (it stops at a completion without content) and no run text reaches
 * the bus. `useMemory: false` says the same thing a second way. One event per
 * paid call, like the usage rows; web chat publishes its own completion and an
 * agent run never reaches that path, so nothing is counted twice.
 */
export function buildAgentUsageEvent(
  binding: RuntimeV2BoundInput,
  response: LlmResponse,
  routingMode: string,
): MessageCompletedPayload {
  const clientSurface = currentClientKind();
  return {
    messageId: binding.messageId,
    threadId: binding.threadId,
    userId: binding.ownerId,
    useMemory: false,
    provider: response.provider,
    model: response.model,
    ...(response.inputTokens === undefined ? {} : { inputTokens: response.inputTokens }),
    ...(response.outputTokens === undefined ? {} : { outputTokens: response.outputTokens }),
    latencyMs: response.latencyMs,
    usedFallback: response.usedFallback,
    routingMode: routingMode as RoutingMode,
    executionSuccess: true,
    finalStatus: 'completed',
    tokenContext: AGENT_USAGE_EVENT_CONTEXT,
    ...(response.tokenEstimated === undefined ? {} : { tokenEstimated: response.tokenEstimated }),
    ...(response.tokenSource === undefined ? {} : { tokenSource: response.tokenSource }),
    ...(clientSurface === undefined ? {} : { clientSurface }),
    timestamp: new Date().toISOString(),
  };
}
