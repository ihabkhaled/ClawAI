// Mirror of the wire strings of @claw/shared-settings (packages/shared-settings/src/enums). The frontend does
// not depend on that package; these strings are stable on the wire (ADR-295).

/** The kind of value a registry setting holds. */
export enum RegistrySettingType {
  Int = 'int',
  Bigint = 'bigint',
  Float = 'float',
  Bool = 'bool',
  Enum = 'enum',
  DurationS = 'duration_s',
  MicroUsd = 'micro_usd',
  ModelId = 'model_id',
}

/** How much care a change needs: `dangerous` demands a written reason and a confirmation. */
export enum RegistrySettingDanger {
  None = 'none',
  Caution = 'caution',
  Dangerous = 'dangerous',
}

/** When a changed value starts to matter. */
export enum RegistrySettingAppliesAt {
  Live = 'live',
  NextRun = 'next_run',
}

/** Where the shown value came from. */
export enum RegistrySettingSource {
  Default = 'default',
  Stored = 'stored',
  InvalidStored = 'invalid_stored',
}

/** What a history row records. */
export enum RegistrySettingChangeAction {
  Update = 'update',
  Reset = 'reset',
}

/** The control a setting is edited with, chosen from its definition. */
export enum RegistrySettingInputKind {
  Switch = 'switch',
  Choice = 'choice',
  Model = 'model',
  Number = 'number',
  Unsupported = 'unsupported',
}

/** Why a typed value cannot be sent; the bounds in the message come from the server's definition. */
export enum RegistrySettingDraftIssue {
  Empty = 'empty',
  NotANumber = 'notANumber',
  NotWhole = 'notWhole',
  BelowMin = 'belowMin',
  AboveMax = 'aboveMax',
  NotAnOption = 'notAnOption',
}

/** What the server said went wrong with a save or a reset. */
export enum RegistrySettingFailure {
  Conflict = 'conflict',
  Refused = 'refused',
  NotPermitted = 'notPermitted',
  Other = 'other',
}

/** Codes the settings API answers with (the `code` of its error body). Wire-stable. */
export enum RegistrySettingErrorCode {
  OutOfBounds = 'SETTING_OUT_OF_BOUNDS',
  WrongType = 'SETTING_WRONG_TYPE',
  RelationViolated = 'SETTING_RELATION_VIOLATED',
  VersionConflict = 'SETTING_VERSION_CONFLICT',
  UnknownKey = 'SETTING_UNKNOWN_KEY',
  NotPermitted = 'SETTING_NOT_PERMITTED',
  ReasonRequired = 'SETTING_REASON_REQUIRED',
  Unavailable = 'SETTING_UNAVAILABLE',
}
