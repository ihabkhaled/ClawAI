/** Where the value a reader or an admin view shows came from. */
export enum SettingSource {
  Default = 'default',
  Stored = 'stored',
  InvalidStored = 'invalid_stored',
}

/** What a history row records. */
export enum SettingChangeAction {
  Update = 'update',
  Reset = 'reset',
}
