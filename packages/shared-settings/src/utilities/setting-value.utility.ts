import {
  BIGINT_SETTING_TYPES,
  FLOAT_TEXT_MAX_LENGTH,
  FLOAT_TEXT_PATTERN,
  INTEGER_TEXT_MAX_LENGTH,
  INTEGER_TEXT_PATTERN,
  MODEL_ID_MAX_LENGTH,
  MODEL_ID_PATTERN,
  SETTING_BOOL_FALSE,
  SETTING_BOOL_TRUE,
  SETTING_MAX_SAFE_BIGINT,
  SETTING_MIN_SAFE_BIGINT,
} from '../constants/setting.constants';
import { SettingType } from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import type {
  SettingBoundInput,
  SettingValidationFailure,
  SettingValidationResult,
  SettingValue,
  SettingValueByType,
  SettingValueSpec,
  SettingWireBound,
  SettingWireValue,
  WholeNumberInput,
} from '../types/setting-definition.types';

/** A bound as it travels in JSON: a decimal string for bigint types, a number otherwise. */
export function toWireBound(type: SettingType, bound: SettingBoundInput): SettingWireBound | null {
  if (bound === null || bound === undefined) {
    return null;
  }
  if (BIGINT_SETTING_TYPES.has(type)) {
    return bound.toString();
  }
  return typeof bound === 'number' ? bound : Number(bound);
}

export function toWireValue(value: SettingValue): SettingWireValue {
  return typeof value === 'bigint' ? value.toString() : value;
}

/** The canonical text a value is stored as. */
export function serializeValue(value: SettingValue): string {
  if (typeof value === 'boolean') {
    return value ? SETTING_BOOL_TRUE : SETTING_BOOL_FALSE;
  }
  return String(value);
}

function failure(
  spec: SettingValueSpec,
  code: SettingValidationFailure['code'],
  message: string,
): SettingValidationFailure {
  return {
    ok: false,
    code,
    message,
    min: toWireBound(spec.type, spec.min),
    max: toWireBound(spec.type, spec.max),
  };
}

function wrongType(spec: SettingValueSpec, expected: string): SettingValidationFailure {
  return failure(spec, SettingErrorCode.WrongType, `must be ${expected}`);
}

function outOfBounds(spec: SettingValueSpec): SettingValidationFailure {
  const min = toWireBound(spec.type, spec.min);
  const max = toWireBound(spec.type, spec.max);
  const range =
    min !== null && max !== null ? `between ${min} and ${max}` : 'inside the allowed range';
  return failure(spec, SettingErrorCode.OutOfBounds, `must be ${range}`);
}

function integerFromText(text: string): bigint | null {
  return text.length > INTEGER_TEXT_MAX_LENGTH || !INTEGER_TEXT_PATTERN.test(text)
    ? null
    : BigInt(text);
}

/** Exact integers only: a number must be a safe integer, a string plain digits. Never rounds. */
function wholeNumberInput(raw: unknown): WholeNumberInput {
  if (typeof raw === 'bigint') {
    return { value: raw };
  }
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw)) {
      return null;
    }
    return Number.isSafeInteger(raw) ? { value: BigInt(raw) } : { unsafe: true };
  }
  if (typeof raw === 'string') {
    const value = integerFromText(raw);
    return value === null ? null : { value };
  }
  return null;
}

function bigintBound(bound: SettingBoundInput, fallback: bigint): bigint {
  return bound === null || bound === undefined ? fallback : BigInt(bound);
}

function validateBigintFamily(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  const parsed = wholeNumberInput(raw);
  if (parsed === null || 'unsafe' in parsed) {
    return wrongType(spec, 'a whole number, sent as a decimal string');
  }
  const min = bigintBound(spec.min, parsed.value);
  const max = bigintBound(spec.max, parsed.value);
  return parsed.value < min || parsed.value > max
    ? outOfBounds(spec)
    : { ok: true, value: parsed.value };
}

function validateWholeNumber(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  const parsed = wholeNumberInput(raw);
  if (parsed === null) {
    return wrongType(spec, 'a whole number');
  }
  if ('unsafe' in parsed) {
    return outOfBounds(spec);
  }
  const min = bigintBound(spec.min, SETTING_MIN_SAFE_BIGINT);
  const max = bigintBound(spec.max, SETTING_MAX_SAFE_BIGINT);
  if (parsed.value < min || parsed.value > max) {
    return outOfBounds(spec);
  }
  if (spec.multipleOf !== undefined && parsed.value % BigInt(spec.multipleOf) !== 0n) {
    return failure(spec, SettingErrorCode.OutOfBounds, `must be a multiple of ${spec.multipleOf}`);
  }
  return { ok: true, value: Number(parsed.value) };
}

function floatInput(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (
    typeof raw === 'string' &&
    raw.length <= FLOAT_TEXT_MAX_LENGTH &&
    FLOAT_TEXT_PATTERN.test(raw)
  ) {
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  }
  return null;
}

function floatBound(bound: SettingBoundInput, fallback: number): number {
  return bound === null || bound === undefined ? fallback : Number(bound);
}

function validateFloat(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  const value = floatInput(raw);
  if (value === null) {
    return wrongType(spec, 'a finite number');
  }
  if (
    value < floatBound(spec.min, Number.NEGATIVE_INFINITY) ||
    value > floatBound(spec.max, Number.POSITIVE_INFINITY)
  ) {
    return outOfBounds(spec);
  }
  return { ok: true, value };
}

function validateBool(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  if (typeof raw === 'boolean') {
    return { ok: true, value: raw };
  }
  if (raw === SETTING_BOOL_TRUE || raw === SETTING_BOOL_FALSE) {
    return { ok: true, value: raw === SETTING_BOOL_TRUE };
  }
  return wrongType(spec, 'true or false');
}

function validateEnum(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  if (typeof raw !== 'string') {
    return wrongType(spec, 'one of the allowed values');
  }
  const options = spec.options ?? [];
  return options.includes(raw)
    ? { ok: true, value: raw }
    : failure(spec, SettingErrorCode.OutOfBounds, `must be one of: ${options.join(', ')}`);
}

function validateModelId(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  return typeof raw !== 'string' || raw.length > MODEL_ID_MAX_LENGTH || !MODEL_ID_PATTERN.test(raw)
    ? wrongType(spec, 'a model id')
    : { ok: true, value: raw };
}

/**
 * The single bounds check, used by the server before it stores a value, by a reader before it
 * serves one, and by the editor before it sends one. Accepts the value or its wire form (a
 * decimal string for bigint and micro-USD). Never rounds and never clamps: a value is valid or
 * it is refused.
 */
export function validateValue<T extends SettingType>(
  spec: SettingValueSpec & { readonly type: T },
  raw: unknown,
): SettingValidationResult<SettingValueByType[T]>;
export function validateValue(spec: SettingValueSpec, raw: unknown): SettingValidationResult {
  switch (spec.type) {
    case SettingType.Int:
    case SettingType.DurationS:
      return validateWholeNumber(spec, raw);
    case SettingType.Bigint:
    case SettingType.MicroUsd:
      return validateBigintFamily(spec, raw);
    case SettingType.Float:
      return validateFloat(spec, raw);
    case SettingType.Bool:
      return validateBool(spec, raw);
    case SettingType.Enum:
      return validateEnum(spec, raw);
    case SettingType.ModelId:
      return validateModelId(spec, raw);
  }
}
