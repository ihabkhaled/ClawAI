/** Where the picture cards of one answer stand. No state is stored until somebody opens the answer. */
export enum AnswerPicturesState {
  WORKING = 'WORKING',
  READY = 'READY',
  /** Looked for once, and nothing may be shown. Final: it is never paid for twice. */
  NONE = 'NONE',
}
