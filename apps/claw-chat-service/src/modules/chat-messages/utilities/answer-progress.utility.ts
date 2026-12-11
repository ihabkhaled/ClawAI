import type {
  LlmResponse,
  MessageRoutedData,
  ResearchExecutionSummary,
  RouteRoadmap,
  StoredProgressSummaryStep,
} from '../types/execution.types';

// The route roadmap and progress steps stored with an answer, so they survive a reload.

export function buildRouteRoadmap(
  payload: MessageRoutedData,
  llmResponse: LlmResponse,
  researchSummary: ResearchExecutionSummary | null,
): RouteRoadmap {
  return {
    routingMode: payload.routingMode,
    routerModel: payload.routerModel ?? null,
    selectedProvider: payload.selectedProvider,
    selectedModel: payload.selectedModel,
    finalProvider: llmResponse.provider,
    finalModel: llmResponse.model,
    finalDisplayName: llmResponse.model,
    steps: buildRouteRoadmapSteps(payload, llmResponse, researchSummary),
    research: researchSummary,
    confidence: payload.confidence ?? null,
    costClass: payload.costClass ?? null,
  };
}

function buildRouteRoadmapSteps(
  payload: MessageRoutedData,
  llmResponse: LlmResponse,
  researchSummary: ResearchExecutionSummary | null,
): RouteRoadmap['steps'] {
  const researchStep: RouteRoadmap['steps'] =
    researchSummary !== null
      ? [
          {
            stage: 'research' as const,
            provider: 'research-service',
            model: researchSummary.workflow,
            displayName: 'Research workflow',
            description: `${String(researchSummary.itemCount)} evidence items collected`,
          },
        ]
      : [];
  const executionStep = {
    stage: 'execution' as const,
    provider: llmResponse.provider,
    model: llmResponse.model,
    displayName: llmResponse.model,
  };
  return [...buildRouterSteps(payload), ...researchStep, executionStep];
}

/** The router and its decision, only on an AUTO turn that named its router. */
function buildRouterSteps(payload: MessageRoutedData): RouteRoadmap['steps'] {
  return payload.routingMode === 'AUTO' && payload.routerModel
    ? [
        {
          stage: 'router' as const,
          provider: 'local-ollama',
          model: payload.routerModel,
          displayName: payload.routerModel,
        },
        {
          stage: 'decision' as const,
          provider: payload.selectedProvider,
          model: payload.selectedModel,
        },
      ]
    : [];
}

export function buildStoredProgressSummary(
  payload: MessageRoutedData,
  llmResponse: LlmResponse,
  researchSummary: ResearchExecutionSummary | null,
): StoredProgressSummaryStep[] {
  const modelActor = `${llmResponse.provider} / ${llmResponse.model}`;
  const steps: StoredProgressSummaryStep[] = [buildRequestAcceptedStep()];
  if (payload.routingMode === 'AUTO') {
    steps.push(buildRoutingStep(payload.routerModel));
  }
  if (researchSummary !== null) {
    steps.push(buildResearchStep(researchSummary));
  }
  steps.push(buildModelSelectedStep(llmResponse, modelActor));
  if (llmResponse.judgeRefereeMetadata !== undefined) {
    steps.push(buildJudgeStep(llmResponse.judgeRefereeMetadata));
  }
  steps.push(buildResponseCompleteStep(modelActor));
  return steps;
}

function buildRequestAcceptedStep(): StoredProgressSummaryStep {
  return {
    label: 'Request accepted',
    description: 'Claw received your message and queued execution.',
    actorType: 'request',
    actorName: 'Claw',
    status: 'completed',
  };
}

function buildRoutingStep(routerModel: string | null | undefined): StoredProgressSummaryStep {
  return {
    label: 'Routing request',
    description: 'The router selected the execution path for this message.',
    actorType: 'router',
    actorName: routerModel ?? 'Auto router',
    status: 'completed',
  };
}

function buildResearchStep(researchSummary: ResearchExecutionSummary): StoredProgressSummaryStep {
  return {
    label: 'Gathering evidence',
    description: `${String(researchSummary.itemCount)} evidence items collected with ${researchSummary.toolsUsed.join(', ') || 'research tools'}.${researchSummary.fetchStrategies.length > 0 ? ` Pages read via ${researchSummary.fetchStrategies.join(', ')}.` : ''}`,
    actorType: 'system',
    actorName: 'Research workflow',
    status: 'completed',
  };
}

function buildModelSelectedStep(
  llmResponse: LlmResponse,
  modelActor: string,
): StoredProgressSummaryStep {
  return {
    label: 'Model selected',
    description: `${llmResponse.provider}/${llmResponse.model} prepared the response.`,
    actorType: 'model',
    actorName: modelActor,
    status: 'completed',
  };
}

function buildJudgeStep(
  judge: NonNullable<LlmResponse['judgeRefereeMetadata']>,
): StoredProgressSummaryStep {
  return {
    label: 'Verifying answer',
    description: `Judge decision: ${judge.judgeDecision}.`,
    actorType: 'judge',
    actorName: judge.judgeModel,
    status: 'completed',
  };
}

function buildResponseCompleteStep(modelActor: string): StoredProgressSummaryStep {
  return {
    label: 'Response complete',
    description: 'The final answer was stored successfully.',
    actorType: 'model',
    actorName: modelActor,
    status: 'completed',
  };
}
