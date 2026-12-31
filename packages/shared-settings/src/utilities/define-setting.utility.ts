import {
  BIGINT_SETTING_TYPES,
  RANGED_SETTING_TYPES,
  SETTING_DESCRIPTION_MAX_LENGTH,
  SETTING_MAX_TTL_SECONDS,
  WHOLE_NUMBER_SETTING_TYPES,
} from '../constants/setting.constants';
import {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingsError } from '../errors/settings.error';
import type {
  LooseSettingDefinition,
  SettingBoundInput,
  SettingDefinition,
  SettingDefinitionInput,
  SettingValueSpec,
} from '../types/setting-definition.types';
import { isValidSettingKey } from './setting-key.utility';
import { validateValue } from './setting-value.utility';

function isOneOf<E extends string>(values: Record<string, E>, candidate: unknown): boolean {
  return Object.values(values).some((value) => value === candidate);
}

function isNonEmptyText(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Is `value` the in-memory kind this numeric type is held as? */
function isFamilyValue(type: SettingType, value: unknown): boolean {
  if (BIGINT_SETTING_TYPES.has(type)) {
    return typeof value === 'bigint';
  }
  if (WHOLE_NUMBER_SETTING_TYPES.has(type)) {
    return typeof value === 'number' && Number.isSafeInteger(value);
  }
  return typeof value === 'number' && Number.isFinite(value);
}

function isAbove(left: unknown, right: unknown): boolean {
  return (
    (typeof left === 'number' || typeof left === 'bigint') &&
    (typeof right === 'number' || typeof right === 'bigint') &&
    left > right
  );
}

/** A usable multipleOf; anything else is reported by the flag checks and never divides. */
function isDivisor(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function rangedProblems(definition: LooseSettingDefinition, type: SettingType): string[] {
  const problems: string[] = [];
  const kind = BIGINT_SETTING_TYPES.has(type) ? 'bigint' : 'number';
  const fields: [string, unknown][] = [
    ['min', definition.min],
    ['max', definition.max],
    ['default', definition.default],
  ];
  for (const [field, value] of fields) {
    if (!isFamilyValue(type, value)) {
      problems.push(`${field} must be an exact ${kind}`);
    }
  }
  if (problems.length > 0) {
    return problems;
  }
  if (isAbove(definition.min, definition.max)) {
    problems.push('min is above max');
    return problems;
  }
  const spec: SettingValueSpec = {
    type,
    min: definition.min as SettingBoundInput,
    max: definition.max as SettingBoundInput,
    ...(isDivisor(definition.multipleOf) ? { multipleOf: definition.multipleOf } : {}),
  };
  if (!validateValue(spec, definition.default).ok) {
    problems.push('default is outside its own min and max, or not a multiple of multipleOf');
  }
  if (
    definition.step !== undefined &&
    !(isFamilyValue(type, definition.step) && isAbove(definition.step, 0))
  ) {
    problems.push('step must be a positive number of the same kind');
  }
  return problems;
}

function enumProblems(definition: LooseSettingDefinition): string[] {
  const { options } = definition;
  if (!Array.isArray(options) || options.length === 0 || !options.every(isNonEmptyText)) {
    return ['options must list at least one non-empty value'];
  }
  if (new Set(options).size !== options.length) {
    return ['options must not repeat a value'];
  }
  return options.includes(definition.default) ? [] : ['default is not one of the options'];
}

function modelProblems(definition: LooseSettingDefinition): string[] {
  const problems: string[] = [];
  if (!isNonEmptyText(definition.modelRole)) {
    problems.push('modelRole is required for a model_id setting');
  }
  if (!validateValue({ type: SettingType.ModelId }, definition.default).ok) {
    problems.push('default is not a valid model id');
  }
  return problems;
}

function typeProblems(definition: LooseSettingDefinition, type: SettingType): string[] {
  if (RANGED_SETTING_TYPES.has(type)) {
    return rangedProblems(definition, type);
  }
  if (type === SettingType.Bool) {
    return typeof definition.default === 'boolean' ? [] : ['default must be true or false'];
  }
  return type === SettingType.Enum ? enumProblems(definition) : modelProblems(definition);
}

function commonProblems(definition: LooseSettingDefinition): string[] {
  const problems: string[] = [];
  if (typeof definition.key !== 'string' || !isValidSettingKey(definition.key)) {
    problems.push('key must look like <scope>.<name>');
  }
  if (!isNonEmptyText(definition.description)) {
    problems.push('description is required');
  } else if ((definition.description as string).length > SETTING_DESCRIPTION_MAX_LENGTH) {
    problems.push('description is too long');
  }
  if (!isNonEmptyText(definition.group)) {
    problems.push('group is required');
  }
  if (typeof definition.unit !== 'string') {
    problems.push('unit must be text (empty for a flag)');
  }
  if (!isOneOf(SettingAppliesAt, definition.appliesAt)) {
    problems.push('appliesAt must be live or next_run');
  }
  if (definition.danger !== undefined && !isOneOf(SettingDanger, definition.danger)) {
    problems.push('danger must be none, caution or dangerous');
  }
  if (definition.failMode !== undefined && !isOneOf(SettingFailMode, definition.failMode)) {
    problems.push('failMode must be default or refuse');
  }
  if (
    definition.ttlSeconds !== undefined &&
    !(
      typeof definition.ttlSeconds === 'number' &&
      Number.isSafeInteger(definition.ttlSeconds) &&
      definition.ttlSeconds >= 1 &&
      definition.ttlSeconds <= SETTING_MAX_TTL_SECONDS
    )
  ) {
    problems.push(`ttlSeconds must be a whole number from 1 to ${SETTING_MAX_TTL_SECONDS}`);
  }
  if (definition.editPermission !== undefined && !isNonEmptyText(definition.editPermission)) {
    problems.push('editPermission must be a non-empty string when given');
  }
  return [...problems, ...optionalFlagProblems(definition)];
}

function optionalFlagProblems(definition: LooseSettingDefinition): string[] {
  const problems: string[] = [];
  const { confidential, multipleOf, type } = definition;
  if (confidential !== undefined && typeof confidential !== 'boolean') {
    problems.push('confidential must be true or false');
  }
  if (
    multipleOf !== undefined &&
    !(isDivisor(multipleOf) && WHOLE_NUMBER_SETTING_TYPES.has(type as SettingType))
  ) {
    problems.push('multipleOf must be a positive whole number on an int or duration_s setting');
  }
  return problems;
}

/** Every reason a definition is wrong; empty when it is sound. */
export function collectDefinitionProblems(definition: LooseSettingDefinition): string[] {
  const problems = commonProblems(definition);
  const { type } = definition;
  return isOneOf(SettingType, type)
    ? [...problems, ...typeProblems(definition, type as SettingType)]
    : [...problems, 'type is not a known setting type'];
}

/**
 * Declares one setting and checks it at once: a bad key, a default outside its own bounds, a
 * min above its max, a model_id without a modelRole all throw here, at module load, so a wrong
 * definition can never reach production as a quiet runtime surprise.
 */
export function defineSetting<T extends SettingType>(
  input: SettingDefinitionInput<T>,
): SettingDefinition<T> {
  const problems = collectDefinitionProblems(input);
  if (problems.length > 0) {
    const key = typeof input.key === 'string' ? input.key : '<no key>';
    throw new SettingsError(
      SettingErrorCode.DefinitionInvalid,
      `Setting "${key}" is invalid: ${problems.join('; ')}`,
      typeof input.key === 'string' ? input.key : null,
    );
  }
  const definition: SettingDefinition<T> = {
    ...input,
    danger: input.danger ?? SettingDanger.None,
    failMode: input.failMode ?? SettingFailMode.Default,
  };
  Object.freeze(definition);
  return definition;
}
