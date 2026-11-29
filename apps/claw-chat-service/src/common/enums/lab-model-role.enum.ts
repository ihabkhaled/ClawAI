/** What a lab asks a model to do, which decides the plan access it needs. */
export enum LabModelRole {
  /** A lane, candidate, tier, stage or role that writes an answer (primary and compare access). */
  ANSWER = 'ANSWER',
  /** The Compare judge or critic (judge access). */
  JUDGE = 'JUDGE',
}
