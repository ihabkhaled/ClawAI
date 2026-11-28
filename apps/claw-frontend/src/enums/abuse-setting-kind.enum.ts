/** How the "Abuse protection" page edits and validates one setting. */
export enum AbuseSettingKind {
  /** The kill switch: stored as the words `true` or `false`. */
  SWITCH = 'SWITCH',
  /** A whole number inside the field's range. An empty value means "use the default". */
  INTEGER = 'INTEGER',
}
