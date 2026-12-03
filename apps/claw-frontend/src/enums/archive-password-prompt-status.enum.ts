// The in-chat password prompt for an ARCHIVE_ENCRYPTED attachment
// (useArchivePasswordPrompt). Wrong-vs-exceeded is decided by the server, not
// counted client-side: WrongPassword means "try again", AttemptsExceeded is
// terminal — no more input is offered.
export enum ArchivePasswordPromptStatus {
  Idle = 'idle',
  Submitting = 'submitting',
  WrongPassword = 'wrong-password',
  AttemptsExceeded = 'attempts-exceeded',
  // The server could not unpack (503): the password was never tried.
  StagingFailed = 'staging-failed',
  Error = 'error',
}
