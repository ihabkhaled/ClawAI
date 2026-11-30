import { OLLAMA_PROVIDER } from '../../../common/constants/execution.constants';
import { LabModelRole } from '../../../common/enums/lab-model-role.enum';
import { parseJudgeModel } from '../../../common/utilities/judge-model-parse.utility';
import { LOCAL_ONLY_LAB_IMAGE_PROVIDERS } from '../constants/local-only.constants';
import type { BestOfNMessageDto } from '../dto/best-of-n-message.dto';
import type { ParallelMessageDto } from '../dto/parallel-message.dto';
import type { PipelineMessageDto } from '../dto/pipeline-message.dto';
import type { LabModelTarget } from '../types/lab-run.types';
import { isOnPremiseModel } from './local-only-turn.utility';

/** One pick as the user named it. No model or AUTO is the platform's own local pick, so it is left out. */
function pick(
  provider: string | undefined | null,
  model: string | undefined | null,
  role: LabModelRole = LabModelRole.ANSWER,
): LabModelTarget[] {
  const wanted = model?.trim() ?? '';
  if (wanted.length === 0 || wanted === 'AUTO') {
    return [];
  }
  const named = provider?.trim() ?? '';
  return [{ provider: named.length === 0 ? OLLAMA_PROVIDER : named, model: wanted, role }];
}

/** A "PROVIDER:model" string; a plain name is a local Ollama model. */
function pickString(
  raw: string | undefined | null,
  role: LabModelRole = LabModelRole.ANSWER,
): LabModelTarget[] {
  const parsed = parseJudgeModel(raw);
  return pick(parsed.provider, parsed.model, role);
}

export function singlePickChoices(
  provider: string | undefined,
  model: string | undefined,
): LabModelTarget[] {
  return pick(provider, model);
}

export function listedChoices(
  entries: ReadonlyArray<{ provider: string; model: string }>,
): LabModelTarget[] {
  return entries.flatMap((entry) => pick(entry.provider, entry.model));
}

export function compareChoices(dto: ParallelMessageDto): LabModelTarget[] {
  return [
    ...listedChoices(dto.models),
    ...(dto.judgeEnabled === true ? pickString(dto.judgeModel, LabModelRole.JUDGE) : []),
    ...(dto.criticEnabled === true ? pickString(dto.criticModel, LabModelRole.JUDGE) : []),
  ];
}

export function bestOfNChoices(dto: BestOfNMessageDto): LabModelTarget[] {
  const picked = pick(dto.requestedProvider, dto.requestedModel);
  return picked.length > 0 ? picked : (dto.models ?? []).flatMap((model) => pickString(model));
}

export function pipelineChoices(dto: PipelineMessageDto): LabModelTarget[] {
  const picked = pick(dto.requestedProvider, dto.requestedModel);
  return picked.length > 0 || dto.template !== 'custom'
    ? picked
    : (dto.customStages ?? []).flatMap((stage) => pickString(stage.model));
}

/** The picks a local-only conversation may not run: anything that would leave the operator's own server. */
export function cloudChoices(choices: readonly LabModelTarget[]): LabModelTarget[] {
  return choices.filter(
    (choice) =>
      !LOCAL_ONLY_LAB_IMAGE_PROVIDERS.has(choice.provider) &&
      !isOnPremiseModel(choice.provider, choice.model),
  );
}
