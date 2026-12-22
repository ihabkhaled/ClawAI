/** What the user wants done with an attached archive, as the planner reads it (ADR-312). */
export enum ArchiveTurnAction {
  /** Ask about the contents, make something new from them, or just give the password. */
  READ = 'READ',
  /** Give the files back. */
  EXTRACT = 'EXTRACT',
  /** Make a new ZIP of the files. */
  REPACKAGE = 'REPACKAGE',
  /** The message is about something else. */
  NONE = 'NONE',
}
