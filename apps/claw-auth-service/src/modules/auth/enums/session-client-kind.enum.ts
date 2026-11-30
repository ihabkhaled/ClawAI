export enum SessionClientKind {
  WEB = 'WEB',
  VSCODE = 'VSCODE',
  CLI = 'CLI',
  /** The client said nothing at sign-in. Never counted as WEB. Not accepted as input. */
  UNKNOWN = 'UNKNOWN',
}
