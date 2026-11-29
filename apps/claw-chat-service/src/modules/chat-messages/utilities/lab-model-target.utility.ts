import { OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { LabModelRole } from '../../../common/enums/lab-model-role.enum';
import { ModelSelectionMode } from '../../../common/enums/model-selection-mode.enum';
import { parseJudgeModel } from '../../../common/utilities/judge-model-parse.utility';
import { LAB_LOCAL_PROVIDERS } from '../constants/lab-run.constants';
import type { PipelineMessageDto } from '../dto/pipeline-message.dto';
import type { ParallelMessageDto } from '../dto/parallel-message.dto';
import type { BestOfNMessageDto } from '../dto/best-of-n-message.dto';
import type { AdvancedModelSelectionResolution } from '../types/advanced-model-selection.types';
import type { LabModelTarget } from '../types/lab-run.types';

/** True for the user's own runtime. A connector provider ('OLLAMA' is Ollama Cloud) is never local. */
export function isLocalLabProvider(provider: string): boolean {
  return LAB_LOCAL_PROVIDERS.has(provider.trim().toLowerCase());
}

/**
 * The provider and model one lab call dials. The user's own pick keeps the provider they named; any other model
 * string is read as "PROVIDER:model", else it is a local model.
 */
export function resolveLabCallTarget(
  model: string,
  selection: AdvancedModelSelectionResolution,
): { provider: string; model: string } {
  if (
    selection.modelSelectionMode === ModelSelectionMode.MANUAL_MODEL &&
    model === selection.actualModel
  ) {
    return { provider: selection.actualProvider, model };
  }
  const parsed = parseJudgeModel(model);
  return {
    provider: parsed.provider ?? OLLAMA_PROVIDER,
    model: parsed.model.length > 0 ? parsed.model : model,
  };
}

function targetOf(
  provider: string | undefined | null,
  model: string | undefined | null,
  role: LabModelRole = LabModelRole.ANSWER,
): LabModelTarget[] {
  const named = provider?.trim() ?? '';
  const wanted = model?.trim() ?? '';
  return named.length === 0 || wanted.length === 0 || isLocalLabProvider(named)
    ? []
    : [{ provider: named, model: wanted, role }];
}

/** The connector model inside a "PROVIDER:model" string; none for a plain (local) name or AUTO. */
function targetOfModelString(
  raw: string | undefined | null,
  role: LabModelRole = LabModelRole.ANSWER,
): LabModelTarget[] {
  const parsed = parseJudgeModel(raw);
  return targetOf(parsed.provider, parsed.model, role);
}

/** The one model a lab's picker named, when it is a connector model. */
export function selectedLabTargets(
  requestedProvider: string | undefined,
  requestedModel: string | undefined,
): LabModelTarget[] {
  return requestedModel?.trim() === 'AUTO' ? [] : targetOf(requestedProvider, requestedModel);
}

/** Consensus candidates and escalation tiers. */
export function listedLabTargets(
  entries: ReadonlyArray<{ provider: string; model: string }>,
): LabModelTarget[] {
  return entries.flatMap((entry) => targetOf(entry.provider, entry.model));
}

export function compareLabTargets(dto: ParallelMessageDto): LabModelTarget[] {
  return [
    ...listedLabTargets(dto.models),
    ...(dto.judgeEnabled === true ? targetOfModelString(dto.judgeModel, LabModelRole.JUDGE) : []),
    ...(dto.criticEnabled === true ? targetOfModelString(dto.criticModel, LabModelRole.JUDGE) : []),
  ];
}

function hasPickedModel(requestedModel: string | undefined): boolean {
  const wanted = requestedModel?.trim() ?? '';
  return wanted.length > 0 && wanted !== 'AUTO';
}

/** A picked model runs every candidate; otherwise `models[]` may name connector models. */
export function bestOfNLabTargets(dto: BestOfNMessageDto): LabModelTarget[] {
  return hasPickedModel(dto.requestedModel)
    ? selectedLabTargets(dto.requestedProvider, dto.requestedModel)
    : (dto.models ?? []).flatMap((model) => targetOfModelString(model));
}

/** A picked model runs every stage; otherwise a custom stage may name a connector model. */
export function pipelineLabTargets(dto: PipelineMessageDto): LabModelTarget[] {
  if (hasPickedModel(dto.requestedModel)) {
    return selectedLabTargets(dto.requestedProvider, dto.requestedModel);
  }
  return dto.template === 'custom'
    ? (dto.customStages ?? []).flatMap((stage) => targetOfModelString(stage.model))
    : [];
}
