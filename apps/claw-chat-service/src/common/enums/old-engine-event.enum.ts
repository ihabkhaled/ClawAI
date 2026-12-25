/** What a coding-agent client still did on the old chat engine. */
export enum OldEngineEvent {
  /** A send, regenerate or edit: a turn the old engine answered. */
  TURN = 'turn',
  /** A side-by-side comparison. Counted apart: not decided whether it is part of the old engine. */
  COMPARE = 'compare',
}
