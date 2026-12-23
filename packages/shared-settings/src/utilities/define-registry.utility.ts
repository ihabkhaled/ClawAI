import { RANGED_SETTING_TYPES } from '../constants/setting.constants';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingsError } from '../errors/settings.error';
import type {
  AnySettingDefinition,
  DefineRegistryOptions,
  SettingDefinitionMap,
  SettingRelation,
  SettingsRegistry,
  SettingValue,
} from '../types/setting-definition.types';
import { isValidSettingScope } from './setting-key.utility';
import { describeRelation, findRelationViolations } from './setting-relations.utility';
import { SettingRelationOperator } from '../enums/setting-relation-operator.enum';

function invalid(scope: string, problem: string): SettingsError {
  return new SettingsError(
    SettingErrorCode.DefinitionInvalid,
    `Settings registry "${scope}" is invalid: ${problem}`,
  );
}

function indexDefinitions(
  scope: string,
  defs: SettingDefinitionMap,
): Map<string, AnySettingDefinition> {
  const byKey = new Map<string, AnySettingDefinition>();
  for (const [name, definition] of Object.entries(defs)) {
    if (!definition.key.startsWith(`${scope}.`)) {
      throw invalid(scope, `"${name}" has key "${definition.key}", outside the scope`);
    }
    if (byKey.has(definition.key)) {
      throw invalid(scope, `the key "${definition.key}" is defined twice`);
    }
    byKey.set(definition.key, definition);
  }
  return byKey;
}

function checkRelation(
  scope: string,
  relation: SettingRelation,
  byKey: ReadonlyMap<string, AnySettingDefinition>,
): void {
  const left = byKey.get(relation.left);
  const right = byKey.get(relation.right);
  if (left === undefined || right === undefined) {
    throw invalid(
      scope,
      `relation "${describeRelation(relation)}" names a key that is not defined`,
    );
  }
  if (relation.left === relation.right) {
    throw invalid(scope, `relation "${describeRelation(relation)}" compares a key with itself`);
  }
  if (!Object.values(SettingRelationOperator).includes(relation.operator)) {
    throw invalid(scope, `relation on "${relation.left}" has an unknown operator`);
  }
  if (!RANGED_SETTING_TYPES.has(left.type) || !RANGED_SETTING_TYPES.has(right.type)) {
    throw invalid(scope, `relation "${describeRelation(relation)}" needs two numeric settings`);
  }
}

function assertDefaultsHold(
  scope: string,
  relations: readonly SettingRelation[],
  byKey: ReadonlyMap<string, AnySettingDefinition>,
): void {
  const defaults = new Map<string, SettingValue>(
    [...byKey.values()].map((definition): [string, SettingValue] => [
      definition.key,
      definition.default,
    ]),
  );
  const broken = findRelationViolations(relations, defaults);
  if (broken.length > 0) {
    throw invalid(scope, `the defaults break: ${broken.map(describeRelation).join('; ')}`);
  }
}

function buildRegistry<D extends SettingDefinitionMap>(
  scopes: readonly [string, ...string[]],
  settings: D,
  byKey: ReadonlyMap<string, AnySettingDefinition>,
  relations: readonly SettingRelation[],
): SettingsRegistry<D> {
  const keys = Object.freeze([...byKey.keys()]);
  return Object.freeze({
    scope: scopes[0],
    scopes: Object.freeze([...new Set(scopes)]),
    settings,
    definitions: Object.freeze([...byKey.values()]),
    relations: Object.freeze([...relations]),
    get: (key: string): AnySettingDefinition | undefined => byKey.get(key),
    has: (key: string): boolean => byKey.has(key),
    keys: (): readonly string[] => keys,
  });
}

/**
 * Groups the definitions of one scope behind a typed accessor map and checks the whole set at
 * once: duplicate keys, keys outside the scope, relations over keys that do not exist, and
 * relations the defaults themselves would break all throw at module load.
 */
export function defineRegistry<D extends SettingDefinitionMap>(
  scope: string,
  defs: D,
  options: DefineRegistryOptions = {},
): SettingsRegistry<D> {
  if (!isValidSettingScope(scope)) {
    throw invalid(scope, 'the scope must be lowercase letters, digits and hyphens');
  }
  const byKey = indexDefinitions(scope, defs);
  const relations = options.relations ?? [];
  for (const relation of relations) {
    checkRelation(scope, relation, byKey);
  }
  assertDefaultsHold(scope, relations, byKey);
  return buildRegistry([scope], defs, byKey, relations);
}

/**
 * One registry for a service that hosts settings of other scopes beside its own (file-service holds
 * `file.*` and the convert worker's `convert.*`). Several registries of one scope may be combined
 * too. The accessor map and the scope name stay the host's; every other registry keeps its own map.
 */
export function combineRegistries<D extends SettingDefinitionMap>(
  host: SettingsRegistry<D>,
  ...others: readonly SettingsRegistry[]
): SettingsRegistry<D> {
  const byKey = new Map<string, AnySettingDefinition>();
  for (const definition of [host, ...others].flatMap((registry) => registry.definitions)) {
    if (byKey.has(definition.key)) {
      throw invalid(host.scope, `the key "${definition.key}" is defined twice`);
    }
    byKey.set(definition.key, definition);
  }
  return buildRegistry(
    [host.scope, ...[host, ...others].flatMap((registry) => registry.scopes)],
    host.settings,
    byKey,
    [host, ...others].flatMap((registry) => registry.relations),
  );
}
