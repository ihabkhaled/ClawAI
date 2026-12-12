import {
  REGISTRY_SETTING_INTEGER_PATTERN,
  REGISTRY_SETTING_SCOPE_PATTERN,
} from '@/constants/registry-settings.constants';
import {
  RegistrySettingDraftIssue,
  RegistrySettingErrorCode,
  RegistrySettingFailure,
  RegistrySettingInputKind,
  RegistrySettingType,
} from '@/enums/registry-setting.enum';
import type {
  RegistrySettingBound,
  RegistrySettingDraftResult,
  RegistrySettingFailureInfo,
  RegistrySettingGroup,
  RegistrySettingValue,
  RegistrySettingView,
} from '@/types/registry-settings.types';

const WHOLE_TYPES: ReadonlySet<RegistrySettingType> = new Set([
  RegistrySettingType.Int,
  RegistrySettingType.DurationS,
]);
const BIGINT_TYPES: ReadonlySet<RegistrySettingType> = new Set([
  RegistrySettingType.Bigint,
  RegistrySettingType.MicroUsd,
]);

export function isValidRegistryScope(scope: string): boolean {
  return REGISTRY_SETTING_SCOPE_PATTERN.test(scope);
}

/** Settings of one category together, in the order the server listed them. */
export function groupRegistrySettings(
  items: readonly RegistrySettingView[],
): RegistrySettingGroup[] {
  const groups = new Map<string, RegistrySettingView[]>();
  for (const item of items) {
    groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  }
  return [...groups].map(([name, grouped]) => ({ name, items: grouped }));
}

/** The control a definition is edited with. An orphan row has no definition, so no control. */
export function registryInputKind(view: RegistrySettingView): RegistrySettingInputKind {
  switch (view.type) {
    case RegistrySettingType.Bool:
      return RegistrySettingInputKind.Switch;
    case RegistrySettingType.Enum:
      return view.options === null
        ? RegistrySettingInputKind.Unsupported
        : RegistrySettingInputKind.Choice;
    case RegistrySettingType.ModelId:
      return RegistrySettingInputKind.Model;
    case RegistrySettingType.Int:
    case RegistrySettingType.Bigint:
    case RegistrySettingType.Float:
    case RegistrySettingType.DurationS:
    case RegistrySettingType.MicroUsd:
      return RegistrySettingInputKind.Number;
    default:
      return RegistrySettingInputKind.Unsupported;
  }
}

/** The text an input starts with for the stored value. */
export function registryDraftText(value: RegistrySettingValue): string {
  return String(value);
}

/** Compares as the setting's own type; a bound that cannot be read is no bound. */
function outside(
  text: string,
  bound: RegistrySettingBound,
  asBigint: boolean,
  above: boolean,
): boolean {
  try {
    const [value, limit] = asBigint ? [BigInt(text), BigInt(bound)] : [Number(text), Number(bound)];
    return above ? value > limit : value < limit;
  } catch {
    return false;
  }
}

function parseNumber(
  view: RegistrySettingView,
  type: RegistrySettingType,
  text: string,
): RegistrySettingDraftResult {
  if (text === '') {
    return { ok: false, issue: RegistrySettingDraftIssue.Empty };
  }
  if (!Number.isFinite(Number(text))) {
    return { ok: false, issue: RegistrySettingDraftIssue.NotANumber };
  }
  const asBigint = BIGINT_TYPES.has(type);
  if ((asBigint || WHOLE_TYPES.has(type)) && !REGISTRY_SETTING_INTEGER_PATTERN.test(text)) {
    return { ok: false, issue: RegistrySettingDraftIssue.NotWhole };
  }
  // The bounds are the server's: this only reads them back, it never carries a copy.
  if (view.min !== null && outside(text, view.min, asBigint, false)) {
    return { ok: false, issue: RegistrySettingDraftIssue.BelowMin, bound: view.min };
  }
  if (view.max !== null && outside(text, view.max, asBigint, true)) {
    return { ok: false, issue: RegistrySettingDraftIssue.AboveMax, bound: view.max };
  }
  return { ok: true, value: asBigint ? BigInt(text).toString() : Number(text) };
}

/** Turns what the admin typed into the wire value, or says why not; bounds come from the definition only. */
export function parseRegistryDraft(
  view: RegistrySettingView,
  draft: string,
): RegistrySettingDraftResult {
  const text = draft.trim();
  switch (registryInputKind(view)) {
    case RegistrySettingInputKind.Switch:
      return { ok: true, value: text === 'true' };
    case RegistrySettingInputKind.Choice:
      return view.options?.includes(text) === true
        ? { ok: true, value: text }
        : { ok: false, issue: RegistrySettingDraftIssue.NotAnOption };
    case RegistrySettingInputKind.Model:
      return text === ''
        ? { ok: false, issue: RegistrySettingDraftIssue.Empty }
        : { ok: true, value: text };
    case RegistrySettingInputKind.Number:
      return view.type === null
        ? { ok: false, issue: RegistrySettingDraftIssue.NotANumber }
        : parseNumber(view, view.type, text);
    default:
      return { ok: false, issue: RegistrySettingDraftIssue.NotAnOption };
  }
}

type ErrorLike = { status?: unknown; code?: unknown; message?: unknown };

/** Sorts a refused save or reset: someone else changed the row, the server refused the value, or something else. */
export function registryFailureOf(error: unknown): RegistrySettingFailureInfo {
  const { status, code, message }: ErrorLike =
    typeof error === 'object' && error !== null ? error : {};
  const text = typeof message === 'string' ? message : '';
  if (status === 409 || code === RegistrySettingErrorCode.VersionConflict) {
    return { kind: RegistrySettingFailure.Conflict, message: text };
  }
  if (status === 403 || code === RegistrySettingErrorCode.NotPermitted) {
    return { kind: RegistrySettingFailure.NotPermitted, message: text };
  }
  if (status === 400 || status === 404 || code === RegistrySettingErrorCode.ReasonRequired) {
    return { kind: RegistrySettingFailure.Refused, message: text };
  }
  return { kind: RegistrySettingFailure.Other, message: text };
}
