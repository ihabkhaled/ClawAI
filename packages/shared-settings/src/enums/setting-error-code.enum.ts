/** Every code the package returns or throws. Wire-stable. */
export enum SettingErrorCode {
  OutOfBounds = 'SETTING_OUT_OF_BOUNDS',
  WrongType = 'SETTING_WRONG_TYPE',
  RelationViolated = 'SETTING_RELATION_VIOLATED',
  VersionConflict = 'SETTING_VERSION_CONFLICT',
  UnknownKey = 'SETTING_UNKNOWN_KEY',
  NotPermitted = 'SETTING_NOT_PERMITTED',
  ReasonRequired = 'SETTING_REASON_REQUIRED',
  Unavailable = 'SETTING_UNAVAILABLE',
  DefinitionInvalid = 'SETTING_DEFINITION_INVALID',
}
