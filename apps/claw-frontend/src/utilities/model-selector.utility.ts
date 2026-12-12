import {
  LOCAL_MODEL_CATEGORY_LABEL_KEYS,
  MODEL_ROLE_LABEL_KEYS,
} from '@/constants/ui-text-label.constants';
import { isPaygBadgedProvider } from '@/utilities/credit.utility';

import type { JudgeModelOption } from '../types/chat.types';
import type { GroupedModels, ModelPickerGroup } from '../types/component.types';
import type { TranslateFunction } from '../types/i18n.types';
import type { ModelScaleText } from '../types/model-scale.types';
import type { LocalModel } from '../types/routing.types';

export function encodeModelValue(provider: string, model: string): string {
  return `${provider}::${model}`;
}

// Flattens useAvailableModels()'s grouped catalog into the normalized shape
// ModelPicker renders. `encodeModelValue` is what the caller decodes back
// into { provider, model } on selection.
//
// `paygBadgeLabel` appends a cost hint to every model on a metered provider.
// It is a BADGE and nothing else: model-selector.tsx carries a written
// invariant that selection is never disabled client-side, and a per-connector
// admin toggle can flip a provider's PAYG status at runtime, so a browser copy
// of that rule would be stale within a minute. The server is the gate.
export function groupedModelsToPickerGroups(
  groupedModels: GroupedModels[],
  paygBadgeLabel?: string,
  lockedLabel?: string,
): ModelPickerGroup[] {
  return groupedModels.map((group) => ({
    key: group.provider,
    label: group.label,
    options: group.models.map((model) => ({
      value: encodeModelValue(model.provider, model.model),
      label: model.displayName,
      capabilities: model.capabilities,
      isLocked: model.isLocked,
      lockedLabel: model.isLocked === true ? lockedLabel : undefined,
      costClass: model.costClass,
      outsideAllowance: model.outsideAllowance,
      scale: model.scale,
      specifications: buildModelSpecifications(
        model.provider,
        model.specifications,
        paygBadgeLabel,
      ),
    })),
  }));
}

function buildModelSpecifications(
  provider: string,
  specifications: string[] | undefined,
  paygBadgeLabel: string | undefined,
): string[] | undefined {
  if (paygBadgeLabel === undefined || !isPaygBadgedProvider(provider)) {
    return specifications;
  }
  return [...(specifications ?? []), paygBadgeLabel];
}

export function decodeModelValue(value: string): { provider: string; model: string } | null {
  const parts = value.split('::');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  return { provider: parts[0], model: parts[1] };
}

// Judge/critic model pickers (compare-judge-controls, compare-critic-controls)
// source a flat, ungrouped JudgeModelOption[] from useJudgeModelOptions()
// rather than useAvailableModels()'s grouped catalog. The null-value "auto"
// entry (if present) is dropped here — ModelPicker's own `autoOption` prop is
// the single canonical "Auto" row for these two callers.
export function judgeModelOptionsToPickerGroups(
  options: JudgeModelOption[],
  lockedLabel?: string,
): ModelPickerGroup[] {
  const concreteOptions = options.filter(
    (
      option,
    ): option is {
      value: string;
      label: string;
      isLocked?: boolean;
      scale?: ModelScaleText;
    } => option.value !== null,
  );
  if (concreteOptions.length === 0) {
    return [];
  }
  return [
    {
      key: 'judge-models',
      label: '',
      options: concreteOptions.map((option) =>
        option.isLocked === true ? { ...option, lockedLabel } : option,
      ),
    },
  ];
}

export function getLocalModelSpecificationLabels(
  model: LocalModel,
  t: TranslateFunction,
): string[] {
  const labels = new Set<string>();

  for (const assignment of model.roles) {
    if (!assignment.isActive) {
      continue;
    }

    const roleKey = Object.hasOwn(MODEL_ROLE_LABEL_KEYS, assignment.role)
      ? MODEL_ROLE_LABEL_KEYS[assignment.role]
      : undefined;
    if (roleKey !== undefined) {
      labels.add(t(roleKey));
    }
  }

  const categoryKey =
    model.category !== null && Object.hasOwn(LOCAL_MODEL_CATEGORY_LABEL_KEYS, model.category)
      ? LOCAL_MODEL_CATEGORY_LABEL_KEYS[model.category]
      : undefined;
  if (categoryKey !== undefined) {
    labels.add(t(categoryKey));
  }

  if (labels.size === 0) {
    labels.add(t('uiText.modelRole.chatting'));
  }

  return [...labels];
}
