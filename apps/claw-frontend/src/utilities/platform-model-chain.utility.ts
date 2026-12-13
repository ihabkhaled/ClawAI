import { platformModelApiStyleFor } from '@claw/shared-types';
import { modelMatchKey } from '@claw/shared-utilities/model-match-key';

import {
  PLATFORM_MODEL_NON_TEXT_BADGES,
  PLATFORM_SPEECH_PROVIDERS,
  PLATFORM_MODEL_SAVED_GROUP_KEY,
} from '@/constants/platform-model.constants';
import { ModelCapabilityBadge } from '@/enums/model-capability-badge.enum';
import type { GroupedModels, ModelPickerGroup, ModelPickerOption } from '@/types/component.types';
import type {
  PlatformModelCatalog,
  PlatformModelChainView,
  PlatformModelRef,
  PlatformModelUnavailableLabels,
} from '@/types/platform-model.types';
import {
  decodeModelValue,
  encodeModelValue,
  groupedModelsToPickerGroups,
} from '@/utilities/model-selector.utility';

type StoredModel = { connector: string; model: string };

/**
 * The chat catalogue's groups, kept to the connectors the caller can dial and to models that answer
 * in text. The platform pays, so the admin's own plan never locks or dims a model.
 */
function callableGroups(
  groupedModels: GroupedModels[],
  canCall: (provider: string) => boolean,
  needs: ModelCapabilityBadge | null,
): ModelPickerGroup[] {
  const callable = groupedModels
    .filter((group) => canCall(group.provider))
    .map((group) => ({
      ...group,
      models: group.models
        .filter(
          (model) =>
            !PLATFORM_MODEL_NON_TEXT_BADGES.some((badge) => model.capabilities?.includes(badge)) &&
            (needs === null || model.capabilities?.includes(needs) === true),
        )
        .map((model) => ({ ...model, isLocked: false, outsideAllowance: false })),
    }))
    .filter((group) => group.models.length > 0);
  return groupedModelsToPickerGroups(callable);
}

export function platformModelCatalog(
  groupedModels: GroupedModels[],
  isLoading: boolean,
): PlatformModelCatalog {
  const canCall = (provider: string): boolean => platformModelApiStyleFor(provider) !== null;
  const text = callableGroups(groupedModels, canCall, null);
  return {
    text,
    vision: callableGroups(groupedModels, canCall, ModelCapabilityBadge.Vision),
    // Only the providers file-service can send audio to; the server checks the choice again.
    speech: callableGroups(
      groupedModels,
      (provider) => canCall(provider) && PLATFORM_SPEECH_PROVIDERS.includes(provider),
      ModelCapabilityBadge.AudioInput,
    ),
    isLoading,
    isKnown: !isLoading && text.length > 0,
  };
}

/** The text models of the providers a service says it can dial, for a screen with its own list. */
export function textModelGroupsForProviders(
  groupedModels: GroupedModels[],
  providers: readonly string[],
): ModelPickerGroup[] {
  return callableGroups(groupedModels, (provider) => providers.includes(provider), null);
}

/** The picker value of a stored entry: the chat picker's `provider::model`. */
export function platformModelValue(ref: StoredModel): string {
  return encodeModelValue(ref.connector, ref.model);
}

/** One choice as `{connector, model, style}`; null when no platform client can call it. */
export function platformModelRefFromValue(value: string | null): PlatformModelRef | null {
  const decoded = value === null ? null : decodeModelValue(value);
  const style = decoded === null ? null : platformModelApiStyleFor(decoded.provider);
  return decoded === null || style === null
    ? null
    : { connector: decoded.provider, model: decoded.model, style };
}

/** Each entry with the request style its connector takes; an unknown connector keeps its own. */
export function platformModelRefsWithStyles<T extends { connector: string; style: string }>(
  refs: readonly T[],
): T[] {
  return refs.map((ref) => ({
    ...ref,
    style: platformModelApiStyleFor(ref.connector) ?? ref.style,
  }));
}

function matchKeyOfValue(value: string): string {
  const decoded = decodeModelValue(value);
  return decoded === null ? value : modelMatchKey(decoded.provider, decoded.model);
}

/**
 * One chain's picker rows. A saved entry selects its catalogue row under any spelling of its id.
 * One the catalogue does not offer stays visible under its stored name: marked, and not choosable,
 * when the catalogue is known; unmarked while it is not. Nothing stored is ever rewritten.
 */
export function platformModelChainView(
  groups: ModelPickerGroup[],
  refs: readonly StoredModel[],
  isKnown: boolean,
  labels: PlatformModelUnavailableLabels,
): PlatformModelChainView {
  const offered = new Map<string, string>(
    groups.flatMap((group) =>
      group.options.map((option) => [matchKeyOfValue(option.value), option.value] as const),
    ),
  );
  const missing = new Map<string, ModelPickerOption>();
  const rows = refs.map((ref) => {
    const listed = offered.get(modelMatchKey(ref.connector, ref.model));
    if (listed !== undefined) {
      return { value: listed, isUnavailable: false };
    }
    const value = platformModelValue(ref);
    missing.set(value, {
      value,
      label: ref.model,
      isLocked: isKnown,
      lockedLabel: isKnown ? labels.tag : undefined,
    });
    return { value, isUnavailable: isKnown };
  });
  if (missing.size === 0) {
    return { groups, rows };
  }
  const saved = {
    key: PLATFORM_MODEL_SAVED_GROUP_KEY,
    label: labels.group,
    options: [...missing.values()],
  };
  return { groups: [saved, ...groups], rows };
}
