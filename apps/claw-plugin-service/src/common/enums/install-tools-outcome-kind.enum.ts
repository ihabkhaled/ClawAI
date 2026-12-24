/** How reading a platform's tools with one user's own connection ended. */
export enum InstallToolsOutcomeKind {
  STORED = 'STORED',
  /** Signed in and the server answered, but none of its tools can be offered (names, schemas or the cap). */
  NO_USABLE_TOOLS = 'NO_USABLE_TOOLS',
  NOT_SIGNED_IN = 'NOT_SIGNED_IN',
  UNAVAILABLE = 'UNAVAILABLE',
}
