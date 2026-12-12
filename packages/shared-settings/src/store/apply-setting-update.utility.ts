import {
  SETTING_ERROR_STATUS,
  SETTING_FALLBACK_ERROR_STATUS,
} from '../constants/setting.constants';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingChangeAction } from '../enums/setting-state.enum';
import type { SettingActor, SettingErrorBody } from '../types/setting-contract.types';
import type {
  AnySettingDefinition,
  SettingRelation,
  SettingsRegistry,
  SettingValue,
} from '../types/setting-definition.types';
import type { StoredSettingRow } from '../types/setting-reader.types';
import type {
  SettingMutationResult,
  SettingResetInput,
  SettingsStore,
  SettingsStoreTransaction,
  SettingUpdateInput,
} from '../types/setting-store.types';
import { defaultHashOf } from '../utilities/plan-seed.utility';
import { checkSettingReason } from '../utilities/setting-reason.utility';
import { describeRelation, findRelationViolations } from '../utilities/setting-relations.utility';
import { serializeValue, validateValue } from '../utilities/setting-value.utility';
import { canEditSetting, toSettingView } from '../utilities/setting-view.utility';

type Refusal = { ok: false; status: number; error: SettingErrorBody };

function refuse(
  code: SettingErrorCode,
  message: string,
  extra: Partial<SettingErrorBody> = {},
): Refusal {
  return {
    ok: false,
    status: SETTING_ERROR_STATUS.get(code) ?? SETTING_FALLBACK_ERROR_STATUS,
    error: { code, message, ...extra },
  };
}

/** Values every key of the registry would have right now: valid stored values, else defaults. */
function effectiveValues(
  registry: SettingsRegistry,
  rows: readonly StoredSettingRow[],
): Map<string, SettingValue> {
  const values = new Map<string, SettingValue>(
    registry.definitions.map((definition): [string, SettingValue] => [
      definition.key,
      definition.default,
    ]),
  );
  for (const row of rows) {
    const definition = registry.get(row.key);
    const parsed = definition === undefined ? null : validateValue(definition, row.value);
    if (parsed?.ok === true) {
      values.set(row.key, parsed.value);
    }
  }
  return values;
}

function touching(registry: SettingsRegistry, key: string): SettingRelation[] {
  return registry.relations.filter((relation) => relation.left === key || relation.right === key);
}

async function relationRefusal(
  tx: SettingsStoreTransaction,
  registry: SettingsRegistry,
  key: string,
  next: SettingValue,
): Promise<Refusal | null> {
  const relations = touching(registry, key);
  if (relations.length === 0) {
    return null;
  }
  const values = effectiveValues(registry, await tx.list());
  values.set(key, next);
  const [broken] = findRelationViolations(relations, values);
  return broken === undefined
    ? null
    : refuse(SettingErrorCode.RelationViolated, describeRelation(broken));
}

async function conflict(tx: SettingsStoreTransaction, key: string): Promise<Refusal> {
  const currentVersion = (await tx.find(key))?.version ?? 0;
  return refuse(SettingErrorCode.VersionConflict, `${key} changed since you read it`, {
    currentVersion,
  });
}

async function writeUpdate(
  tx: SettingsStoreTransaction,
  registry: SettingsRegistry,
  definition: AnySettingDefinition,
  value: SettingValue,
  reason: string,
  expectedVersion: number,
  actor: SettingActor,
): Promise<SettingMutationResult> {
  const current = await tx.find(definition.key);
  if ((current?.version ?? 0) !== expectedVersion) {
    return conflict(tx, definition.key);
  }
  const canonical = serializeValue(value);
  if (current !== null && current.value === canonical) {
    return { ok: true, view: toSettingView(definition, current, actor) };
  }
  const refusal = await relationRefusal(tx, registry, definition.key, value);
  if (refusal !== null) {
    return refusal;
  }
  const saved = await tx.upsertWithVersion({
    key: definition.key,
    value: canonical,
    expectedVersion,
    actor: actor.id,
    defaultHash: defaultHashOf(definition),
  });
  if (saved === null) {
    return conflict(tx, definition.key);
  }
  await tx.appendHistory({
    key: definition.key,
    action: SettingChangeAction.Update,
    version: saved.version,
    oldValue: current?.value ?? null,
    newValue: canonical,
    reason,
    actor: actor.id,
  });
  return { ok: true, view: toSettingView(definition, saved, actor) };
}

/** The checks that need no store: known key, permission, reason. */
function preflight(
  registry: SettingsRegistry,
  key: string,
  reason: string | undefined,
  actor: SettingActor,
): { definition: AnySettingDefinition; reason: string } | Refusal {
  const definition = registry.get(key);
  if (definition === undefined) {
    return refuse(SettingErrorCode.UnknownKey, `Unknown setting "${key}"`);
  }
  if (!canEditSetting(definition, actor)) {
    return refuse(SettingErrorCode.NotPermitted, `You may not change "${key}"`);
  }
  const checked = checkSettingReason(definition.danger, reason);
  return checked.ok
    ? { definition, reason: checked.reason }
    : refuse(SettingErrorCode.ReasonRequired, checked.message);
}

/**
 * Validates a change and writes it with its history row in one store transaction. Refusals come
 * back as `{ ok: false, status, error }` (400 bounds or type or relation, 403, 404, 409
 * SETTING_VERSION_CONFLICT) for the caller to map onto its own exception type; nothing is
 * thrown for a bad request and nothing is ever clamped.
 */
export async function applySettingUpdate(
  store: SettingsStore,
  registry: SettingsRegistry,
  input: SettingUpdateInput,
  actor: SettingActor,
): Promise<SettingMutationResult> {
  const checked = preflight(registry, input.key, input.reason, actor);
  if ('ok' in checked) {
    return checked;
  }
  const parsed = validateValue(checked.definition, input.value);
  return parsed.ok
    ? store.transaction((tx) =>
        writeUpdate(
          tx,
          registry,
          checked.definition,
          parsed.value,
          checked.reason,
          input.expectedVersion,
          actor,
        ),
      )
    : refuse(parsed.code, `${input.key} ${parsed.message}`, { min: parsed.min, max: parsed.max });
}

async function writeReset(
  tx: SettingsStoreTransaction,
  registry: SettingsRegistry,
  definition: AnySettingDefinition,
  input: SettingResetInput,
  reason: string,
  actor: SettingActor,
): Promise<SettingMutationResult> {
  const current = await tx.find(definition.key);
  if (input.expectedVersion !== undefined && input.expectedVersion !== (current?.version ?? 0)) {
    return conflict(tx, definition.key);
  }
  if (current === null) {
    return { ok: true, view: toSettingView(definition, null, actor) };
  }
  const refusal = await relationRefusal(tx, registry, definition.key, definition.default);
  if (refusal !== null) {
    return refusal;
  }
  if (!(await tx.delete(definition.key, current.version))) {
    return conflict(tx, definition.key);
  }
  await tx.appendHistory({
    key: definition.key,
    action: SettingChangeAction.Reset,
    version: current.version,
    oldValue: current.value,
    newValue: null,
    reason,
    actor: actor.id,
  });
  return { ok: true, view: toSettingView(definition, null, actor) };
}

/** Puts a key back to its registry default by removing its row; the history keeps the old value. */
export async function resetSetting(
  store: SettingsStore,
  registry: SettingsRegistry,
  input: SettingResetInput,
  actor: SettingActor,
): Promise<SettingMutationResult> {
  const checked = preflight(registry, input.key, input.reason, actor);
  return 'ok' in checked
    ? checked
    : store.transaction((tx) =>
        writeReset(tx, registry, checked.definition, input, checked.reason, actor),
      );
}
