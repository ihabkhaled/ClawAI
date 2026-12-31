import {
  OLLAMA_MODEL_RETIREMENTS,
  RETIREMENT_CLOUD_SUFFIXES,
  RETIREMENT_JOINED_FIELDS,
  RETIREMENT_MAX_DEPTH,
  RETIREMENT_OPAQUE_FIELDS,
  RETIREMENT_PAIR_FIELDS,
  RETIREMENT_PROVIDERS,
} from '../constants/model-retirement.constants';
import type { ThreadModelChoices } from '../types/model-retirement.types';

/** The model to use instead, or the same name when it is not retired (yet). */
export function currentModelFor(provider: string, model: string, nowMs = Date.now()): string {
  if (!RETIREMENT_PROVIDERS.has(provider.trim().toUpperCase())) {
    return model;
  }
  const suffix = RETIREMENT_CLOUD_SUFFIXES.find((candidate) => model.endsWith(candidate));
  const bare = suffix === undefined ? model : model.slice(0, -suffix.length);
  const row = OLLAMA_MODEL_RETIREMENTS.find((entry) => entry.model === bare);
  return row !== undefined && nowMs >= row.retiresAtMs ? row.successor : model;
}

/** The same rule for a `PROVIDER:model` string (judge, critic, lab lists). */
export function currentJoinedModel(joined: string, nowMs = Date.now()): string {
  const separator = joined.indexOf(':');
  if (separator < 0) {
    return joined;
  }
  const provider = joined.slice(0, separator);
  const model = joined.slice(separator + 1);
  const current = currentModelFor(provider, model, nowMs);
  return current === model ? joined : `${provider}:${current}`;
}

/** A stored chat's picked, judge and critic models, moved off retired ones. */
export function withCurrentThreadModels<T extends ThreadModelChoices>(
  thread: T,
  nowMs = Date.now(),
): T {
  const { preferredProvider, preferredModel, judgeModel, criticModel } = thread;
  return {
    ...thread,
    preferredModel:
      preferredProvider && preferredModel
        ? currentModelFor(preferredProvider, preferredModel, nowMs)
        : preferredModel,
    judgeModel: judgeModel ? currentJoinedModel(judgeModel, nowMs) : judgeModel,
    criticModel: criticModel ? currentJoinedModel(criticModel, nowMs) : criticModel,
  };
}

/**
 * Moves every model a request body names off retired ones. Only the known field
 * names are touched, so message text and tool schemas pass through unchanged.
 * Returns the very same object when there is nothing to move.
 */
export function withCurrentRequestModels(value: unknown, nowMs = Date.now(), depth = 0): unknown {
  if (depth > RETIREMENT_MAX_DEPTH || value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    const moved = value.map((item: unknown) => withCurrentRequestModels(item, nowMs, depth + 1));
    const items = withoutRepeatedPicks(value, moved);
    return items.some((item, index) => item !== value.at(index)) ? items : value;
  }
  const source = value as Record<string, unknown>;
  const next = new Map<string, unknown>();
  for (const [key, field] of Object.entries(source)) {
    if (RETIREMENT_OPAQUE_FIELDS.has(key)) {
      next.set(key, field);
      continue;
    }
    const moved = RETIREMENT_JOINED_FIELDS.has(key) ? movedJoinedField(field, nowMs) : field;
    next.set(key, withCurrentRequestModels(moved, nowMs, depth + 1));
  }
  for (const [providerKey, modelKey] of RETIREMENT_PAIR_FIELDS) {
    const provider = next.get(providerKey);
    const model = next.get(modelKey);
    if (typeof provider === 'string' && typeof model === 'string') {
      next.set(modelKey, currentModelFor(provider, model, nowMs));
    }
  }
  const changed = Object.entries(source).some(([key, field]) => next.get(key) !== field);
  return changed ? Object.fromEntries(next) : value;
}

/**
 * A list of picks (Compare's lanes) must not name one model twice because two
 * retired ones share a successor. The later one keeps its old name, so its lane
 * says the model is gone instead of running, and charging, the same model twice.
 */
function withoutRepeatedPicks(
  sent: ReadonlyArray<unknown>,
  moved: ReadonlyArray<unknown>,
): ReadonlyArray<unknown> {
  const taken = new Set(sent.map(pickKey));
  return moved.map((item, index) => {
    const original = sent.at(index);
    if (item === original) {
      return item;
    }
    const key = pickKey(item);
    if (key === undefined || !taken.has(key)) {
      taken.add(key);
      return item;
    }
    return original;
  });
}

/** `provider:model` of a `{ provider, model }` entry; nothing for anything else. */
function pickKey(item: unknown): string | undefined {
  if (item === null || typeof item !== 'object') {
    return undefined;
  }
  const { provider, model } = item as Record<string, unknown>;
  return typeof provider === 'string' && typeof model === 'string'
    ? `${provider}:${model}`
    : undefined;
}

function movedJoinedField(field: unknown, nowMs: number): unknown {
  if (typeof field === 'string') {
    return currentJoinedModel(field, nowMs);
  }
  if (!Array.isArray(field)) {
    return field;
  }
  const items = field.map((item: unknown) =>
    typeof item === 'string' ? currentJoinedModel(item, nowMs) : item,
  );
  return items.some((item, index) => item !== field.at(index)) ? items : field;
}
