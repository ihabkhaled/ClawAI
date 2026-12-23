/** `errorParams.reason` of a niche job: the plain cause behind the shared error code. */
export enum NicheReason {
  DISABLED = 'disabled',
  TIMING_UNAVAILABLE = 'timingUnavailable',
  CUE_COUNT_CHANGED = 'cueCountChanged',
  SHIFT_LOSES_CUES = 'shiftLosesCues',
  INVALID_SPEC = 'invalidSpec',
  INVALID_FILE = 'invalidFile',
  NOT_TEXT = 'notText',
  EMPTY = 'empty',
  UNKNOWN_TIME_ZONE = 'unknownTimeZone',
  BANNED_COMMAND = 'bannedCommand',
  UNBALANCED = 'unbalanced',
  NOT_WATERTIGHT = 'notWatertight',
  BODIES_OVERLAP = 'bodiesOverlap',
  PROTECTED = 'protected',
}

/** What the reply should tell the user about the file that was made. */
export enum NicheNote {
  TIME_ZONE_USED = 'timeZoneUsed',
  NOTEBOOK_NOT_RUN = 'notebookNotRun',
  TEX_NOT_COMPILED = 'texNotCompiled',
  STL_UNITS_MM = 'stlUnitsMm',
  SUBTITLE_START_CLAMPED = 'subtitleStartClamped',
}

export enum StlBodyKind {
  SOLID = 'solid',
  CYLINDER = 'cylinder',
  TUBE = 'tube',
}

export enum TexBlockKind {
  HEADING = 'heading',
  PARAGRAPH = 'paragraph',
  EQUATION = 'equation',
  LIST = 'list',
}
