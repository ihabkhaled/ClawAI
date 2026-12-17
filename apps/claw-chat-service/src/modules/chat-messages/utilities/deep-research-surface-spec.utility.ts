import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { DEEP_RESEARCH_SURFACE_SPECS } from '../constants/deep-research-surface-spec.constants';
import type { DeepResearchSurfaceKind } from '../enums/deep-research-surface-kind.enum';
import type {
  DeepResearchSurfacePick,
  DeepResearchSurfaceSpec,
} from '../types/deep-research-surface.types';
import { orchestrationThreadTitle } from './orchestration-thread.utility';

export function surfaceSpec(kind: DeepResearchSurfaceKind): DeepResearchSurfaceSpec {
  const spec = DEEP_RESEARCH_SURFACE_SPECS.get(kind);
  if (spec === undefined) {
    throw new Error(`no surface spec for ${kind}`);
  }
  return spec;
}

/** The title of the thread a surface makes for itself, as its manager titles it. */
export function surfaceThreadTitle(
  kind: DeepResearchSurfaceKind,
  request: Record<string, unknown>,
  content: string,
): string {
  return orchestrationThreadTitle(surfaceSpec(kind).label(request), content);
}

/** True when a step list (an escalation chain, pipeline stages) carries Deep research on any step. */
function anyStepDeep(steps: unknown): boolean {
  return (
    Array.isArray(steps) &&
    steps.some(
      (step: unknown) =>
        typeof step === 'object' &&
        step !== null &&
        Reflect.get(step, 'researchMode') === ResearchMode.DEEP_RESEARCH,
    )
  );
}

/** Whether the request asked for Deep research, on the request or on any step of it. */
export function requestAsksDeepResearch(request: Record<string, unknown>): boolean {
  return (
    request['researchMode'] === ResearchMode.DEEP_RESEARCH ||
    anyStepDeep(request['chain']) ||
    anyStepDeep(request['customStages'])
  );
}

/** The models a request names, as far as it names them: provider and model together, nothing guessed. */
export function requestPicks(request: Record<string, unknown>): DeepResearchSurfacePick[] {
  const named = (value: unknown): DeepResearchSurfacePick[] =>
    (Array.isArray(value) ? value : []).flatMap((entry: unknown) => {
      const provider =
        typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'provider') : null;
      const model =
        typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'model') : null;
      return typeof provider === 'string' && typeof model === 'string' ? [{ provider, model }] : [];
    });
  const provider = request['requestedProvider'] ?? request['targetProvider'];
  const model = request['requestedModel'] ?? request['targetModel'];
  return [
    ...named(request['models']),
    ...named(request['chain']),
    ...(typeof provider === 'string' && typeof model === 'string' ? [{ provider, model }] : []),
  ];
}
