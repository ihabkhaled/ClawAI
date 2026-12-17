import { parseJudgeModel } from '../../../common/utilities/judge-model-parse.utility';
import {
  DEEP_RESEARCH_SURFACE_BEST_OF_N_DEFAULT_CANDIDATES,
  DEEP_RESEARCH_SURFACE_DECOMPOSE_DEFAULT_SUB_TASKS,
  DEEP_RESEARCH_SURFACE_VERIFY_RUNS,
} from '../constants/deep-research-surface-spec.constants';
import { PIPELINE_TEMPLATES } from '../constants/pipeline.constants';
import { DeepResearchSurfaceKind } from '../enums/deep-research-surface-kind.enum';
import type {
  DeepResearchSurfacePick,
  DeepResearchSurfacePickRuns,
  DeepResearchSurfaceRequest,
} from '../types/deep-research-surface.types';
import { isLocalLabProvider } from './lab-model-target.utility';
import { requestPicks } from './deep-research-surface-spec.utility';

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

/** A "PROVIDER:model" string as a pick; none for AUTO, a plain (local) name or an empty value. */
function pickOfString(raw: unknown): DeepResearchSurfacePick[] {
  const parsed = parseJudgeModel(text(raw));
  return parsed.provider === null || parsed.model.length === 0 || parsed.model === 'AUTO'
    ? []
    : [{ provider: parsed.provider, model: parsed.model }];
}

/** The model a lab's own picker named (never AUTO), as pick-with-provider. */
function pickedModel(request: DeepResearchSurfaceRequest): DeepResearchSurfacePick[] {
  const provider = text(request['requestedProvider']) ?? text(request['targetProvider']);
  const model = text(request['requestedModel']) ?? text(request['targetModel']);
  return provider === undefined || model === undefined || model === 'AUTO'
    ? []
    : [{ provider, model }];
}

function repeated(picks: DeepResearchSurfacePick[], times: number): DeepResearchSurfacePick[] {
  return Array.from({ length: times }, () => picks).flat();
}

function numberOf(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback;
}

function pipelineModels(request: DeepResearchSurfaceRequest): DeepResearchSurfacePick[] {
  const picked = pickedModel(request);
  const stages = Array.isArray(request['customStages']) ? request['customStages'] : [];
  if (request['template'] === 'custom') {
    return picked.length > 0
      ? repeated(picked, stages.length)
      : stages.flatMap((stage: unknown) =>
          typeof stage === 'object' && stage !== null
            ? pickOfString(Reflect.get(stage, 'model'))
            : [],
        );
  }
  const template: unknown = Reflect.get(
    PIPELINE_TEMPLATES,
    String(request['template'] ?? 'analyze-reason-format'),
  );
  return repeated(picked, Array.isArray(template) ? template.length : 0);
}

function compareModels(request: DeepResearchSurfaceRequest): DeepResearchSurfacePick[] {
  const judging = request['judgeEnabled'] === true;
  return [
    ...requestPicks(request).filter((pick) => !isLocalLabProvider(pick.provider)),
    ...(judging ? pickOfString(request['judgeModel']) : []),
    ...(judging && request['criticEnabled'] === true ? pickOfString(request['criticModel']) : []),
  ];
}

function modelsOf(
  kind: DeepResearchSurfaceKind,
  request: DeepResearchSurfaceRequest,
): DeepResearchSurfacePick[] {
  switch (kind) {
    case DeepResearchSurfaceKind.COMPARE:
      return compareModels(request);
    case DeepResearchSurfaceKind.CONSENSUS:
    case DeepResearchSurfaceKind.ESCALATION:
      // Every step of a chain is counted: the worst case is that the chain climbs to the end.
      return requestPicks(request);
    case DeepResearchSurfaceKind.PIPELINE:
      return pipelineModels(request);
    case DeepResearchSurfaceKind.DECOMPOSE:
      // The plan and one answer per sub-task.
      return repeated(
        pickedModel(request),
        1 + numberOf(request['maxSubTasks'], DEEP_RESEARCH_SURFACE_DECOMPOSE_DEFAULT_SUB_TASKS),
      );
    case DeepResearchSurfaceKind.BEST_OF_N: {
      const picked = pickedModel(request);
      const candidates = numberOf(request['n'], DEEP_RESEARCH_SURFACE_BEST_OF_N_DEFAULT_CANDIDATES);
      const listed = Array.isArray(request['models']) ? request['models'] : [];
      return picked.length > 0
        ? repeated(picked, candidates)
        : listed.flatMap((model: unknown) => pickOfString(model));
    }
    case DeepResearchSurfaceKind.VERIFY:
      return repeated(pickedModel(request), DEEP_RESEARCH_SURFACE_VERIFY_RUNS);
    default:
      // Repair, cost ensemble and role pack: the picked model once; runs the request does not name count as one.
      return pickedModel(request);
  }
}

/**
 * EVERY model call the surface will make from the job's sources, one entry per run (a model that runs twice appears
 * twice): the start check adds up their estimates, so a send is refused before a paid job starts whose answers could
 * not be written. Local models are not counted (they take nothing from the allowance), and neither is a run whose model
 * the request leaves to the router (AUTO): it is not known before the run.
 */
export function surfaceRunModels(
  kind: DeepResearchSurfaceKind,
  request: DeepResearchSurfaceRequest,
): DeepResearchSurfacePick[] {
  return modelsOf(kind, request).filter((pick) => !isLocalLabProvider(pick.provider));
}

/** The runs of each distinct model, in the order the models first appear. */
export function runsPerModel(
  picks: readonly DeepResearchSurfacePick[],
): DeepResearchSurfacePickRuns[] {
  const counted = new Map<string, DeepResearchSurfacePickRuns>();
  for (const pick of picks) {
    const key = `${pick.provider}\u0000${pick.model}`;
    const known = counted.get(key);
    counted.set(
      key,
      known === undefined ? { ...pick, runs: 1 } : { ...known, runs: known.runs + 1 },
    );
  }
  return [...counted.values()];
}
