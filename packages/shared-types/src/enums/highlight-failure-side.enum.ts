/** Whose side a Highlight failure is on: it decides what the user is told and what an administrator fixes. */
export enum HighlightFailureSide {
  /** The user's plan, credit, daily limit, video or link. The message tells them plainly. */
  USER = 'USER',
  /** Anything that is ours: a model, a provider, a limit we introduced. The platform fixes or bypasses it. */
  SYSTEM = 'SYSTEM',
}
