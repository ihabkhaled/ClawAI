/** The kind of value a setting holds. The wire strings are stable: they are stored and sent as-is. */
export enum SettingType {
  Int = 'int',
  Bigint = 'bigint',
  Float = 'float',
  Bool = 'bool',
  Enum = 'enum',
  DurationS = 'duration_s',
  MicroUsd = 'micro_usd',
  ModelId = 'model_id',
}

/** How much care an admin must take before changing a setting. `dangerous` demands a written reason. */
export enum SettingDanger {
  None = 'none',
  Caution = 'caution',
  Dangerous = 'dangerous',
}

/** When a changed value starts to matter: at once, or only for work that starts afterwards. */
export enum SettingAppliesAt {
  Live = 'live',
  NextRun = 'next_run',
}

/** What a reader does for this key when it has never loaded the table: serve the default, or refuse. */
export enum SettingFailMode {
  Default = 'default',
  Refuse = 'refuse',
}
