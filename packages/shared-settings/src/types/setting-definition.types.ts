import type {
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '../enums/setting-definition.enum';
import type { SettingErrorCode } from '../enums/setting-error-code.enum';
import type { SettingRelationOperator } from '../enums/setting-relation-operator.enum';

/** The JS value each setting type is held as in memory. */
export type SettingValueByType = {
  [SettingType.Int]: number;
  [SettingType.Bigint]: bigint;
  [SettingType.Float]: number;
  [SettingType.Bool]: boolean;
  [SettingType.Enum]: string;
  [SettingType.DurationS]: number;
  [SettingType.MicroUsd]: bigint;
  [SettingType.ModelId]: string;
};

export type SettingValue = SettingValueByType[SettingType];

/** Types that carry a min and a max. */
export type RangedSettingType =
  | SettingType.Int
  | SettingType.Bigint
  | SettingType.Float
  | SettingType.DurationS
  | SettingType.MicroUsd;

/** How a value travels in JSON: bigint and micro-USD as decimal strings, never as numbers. */
export type SettingWireValue = number | string | boolean;
export type SettingWireBound = number | string;

type RangeFields<T extends SettingType> = T extends RangedSettingType
  ? {
      min: SettingValueByType[T];
      max: SettingValueByType[T];
      /** Editor increment; the same family as the value. */
      step?: SettingValueByType[T];
    }
  : { min?: undefined; max?: undefined; step?: undefined };

type EnumFields<T extends SettingType> = T extends SettingType.Enum
  ? { options: readonly string[] }
  : { options?: undefined };

type ModelFields<T extends SettingType> = T extends SettingType.ModelId
  ? { modelRole: string }
  : { modelRole?: undefined };

/** Everything a definition states, before the defaults for danger and failMode are filled in. */
export type SettingDefinitionCore<T extends SettingType> = {
  /** `<scope>.<name>`, validated by `isValidSettingKey`. */
  key: string;
  type: T;
  default: SettingValueByType[T];
  /** English, shown to admins. */
  description: string;
  /** Section the admin screen files it under. */
  group: string;
  /** `seconds`, `micro-USD`, `clips`; empty for a unitless flag. */
  unit: string;
  appliesAt: SettingAppliesAt;
  /** Cache lifetime for this key; kill switches may want 15. */
  ttlSeconds?: number;
  /** Permission an admin needs to edit it; without one, the caller's general edit right decides. */
  editPermission?: string;
  /**
   * The value is private to those who may change it: `toSettingView` and `redactHistory` hide it from any
   * other viewer. The owning service must also keep it out of its audit line and never log it.
   */
  confidential?: boolean;
  /**
   * `int` and `duration_s` only: a value that is not a multiple of this is refused. `step` is only the
   * editor's increment and refuses nothing.
   */
  multipleOf?: number;
} & RangeFields<T> &
  EnumFields<T> &
  ModelFields<T>;

export type SettingDefinitionInput<T extends SettingType> = SettingDefinitionCore<T> & {
  danger?: SettingDanger;
  failMode?: SettingFailMode;
};

export type SettingDefinition<T extends SettingType = SettingType> = SettingDefinitionCore<T> & {
  danger: SettingDanger;
  failMode: SettingFailMode;
};

/** Any definition, whatever its type: the union of every `SettingDefinition<T>`. */
export type AnySettingDefinition = { [T in SettingType]: SettingDefinition<T> }[SettingType];

export type SettingDefinitionMap = Readonly<Record<string, AnySettingDefinition>>;

/** A rule across two numeric keys of one registry: `left <operator> right`. */
export type SettingRelation = {
  left: string;
  operator: SettingRelationOperator;
  right: string;
};

export type DefineRegistryOptions = {
  relations?: readonly SettingRelation[];
};

export type SettingsRegistry<D extends SettingDefinitionMap = SettingDefinitionMap> = {
  readonly scope: string;
  /** Every scope its keys belong to: its own, plus those `combineRegistries` hosts beside it. */
  readonly scopes: readonly string[];
  /** The accessor map: `registry.settings.maxClips` is that exact, typed definition. */
  readonly settings: D;
  readonly definitions: readonly AnySettingDefinition[];
  readonly relations: readonly SettingRelation[];
  get(key: string): AnySettingDefinition | undefined;
  has(key: string): boolean;
  keys(): readonly string[];
};

/** What `validateValue` needs to know: a definition satisfies it, and so does a wire view. */
export type SettingValueSpec = {
  readonly type: SettingType;
  readonly min?: SettingWireBound | bigint | null;
  readonly max?: SettingWireBound | bigint | null;
  readonly options?: readonly string[] | null;
  readonly multipleOf?: number;
};

export type SettingValidationFailure = {
  ok: false;
  code: SettingErrorCode.OutOfBounds | SettingErrorCode.WrongType;
  message: string;
  min: SettingWireBound | null;
  max: SettingWireBound | null;
};

export type SettingValidationResult<V extends SettingValue = SettingValue> =
  { ok: true; value: V } | SettingValidationFailure;

export type SettingNumeric = number | bigint;

/** A bound as a spec or a wire view carries it. */
export type SettingBoundInput = SettingWireBound | bigint | null | undefined;

/** An integer read from untrusted input: exact, or flagged as past the safe range. */
export type WholeNumberInput = { value: bigint } | { unsafe: true } | null;

/** What a definition looks like before it is trusted: every field unknown. */
export type LooseSettingDefinition = {
  key?: unknown;
  type?: unknown;
  default?: unknown;
  min?: unknown;
  max?: unknown;
  step?: unknown;
  options?: unknown;
  modelRole?: unknown;
  description?: unknown;
  group?: unknown;
  unit?: unknown;
  appliesAt?: unknown;
  danger?: unknown;
  failMode?: unknown;
  ttlSeconds?: unknown;
  editPermission?: unknown;
  confidential?: unknown;
  multipleOf?: unknown;
};
