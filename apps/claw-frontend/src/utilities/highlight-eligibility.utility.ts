// The model picker offers what the server's admission accepts, the same check the estimate and the
// create call run. The browser decides nothing: it only draws the answer.

import { HighlightErrorCode } from '@claw/shared-types';
import type { HighlightModelAdmissionView, HighlightModelRef } from '@claw/shared-types';

import { HIGHLIGHT_ELIGIBILITY_CHUNK } from '@/constants/highlight-wizard.constants';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import type { GroupedModels, ModelSelection } from '@/types';
import { modelSeesImages } from '@/utilities/media-capabilities.utility';

function keyOf(provider: string, model: string): string {
  return JSON.stringify([provider, model]);
}

/** Split into requests of the size the server accepts. */
export function chunkHighlightModelRefs(refs: readonly HighlightModelRef[]): HighlightModelRef[][] {
  const chunks: HighlightModelRef[][] = [];
  for (let start = 0; start < refs.length; start += HIGHLIGHT_ELIGIBILITY_CHUNK) {
    chunks.push(refs.slice(start, start + HIGHLIGHT_ELIGIBILITY_CHUNK));
  }
  return chunks;
}

/**
 * One row as the server answered it. Accepted: selectable. Not allowed (the plan): the app's locked
 * look. Anything else (no price of its own, not offered) can never judge, so it is not shown. Who can
 * see images is the server's answer too; chat's free-allowance dimming does not apply here.
 */
function judged(
  model: ModelSelection,
  answer: HighlightModelAdmissionView | undefined,
): ModelSelection[] {
  const isLocked = answer?.refusal === HighlightErrorCode.HIGHLIGHT_MODEL_NOT_ALLOWED;
  if (answer === undefined || (answer.refusal !== null && !isLocked)) {
    return [];
  }
  const others = (model.capabilities ?? []).filter(
    (badge) => badge !== ModelCapabilityBadge.Vision,
  );
  return [
    {
      ...model,
      isLocked,
      outsideAllowance: undefined,
      capabilities: answer.supportsVision ? [...others, ModelCapabilityBadge.Vision] : others,
    },
  ];
}

/** The "Sees images" filter: only the rows that read images, and no empty provider heading. */
export function keepSeeingModelGroups(groups: readonly GroupedModels[]): GroupedModels[] {
  return groups
    .map((group) => ({ ...group, models: group.models.filter(modelSeesImages) }))
    .filter((group) => group.models.length > 0);
}

export function applyHighlightEligibility(
  groups: readonly GroupedModels[],
  answers: readonly HighlightModelAdmissionView[],
): GroupedModels[] {
  const byKey = new Map(answers.map((answer) => [keyOf(answer.provider, answer.model), answer]));
  return groups
    .map((group) => ({
      ...group,
      models: group.models.flatMap((model) =>
        judged(model, byKey.get(keyOf(model.provider, model.model))),
      ),
    }))
    .filter((group) => group.models.length > 0);
}
