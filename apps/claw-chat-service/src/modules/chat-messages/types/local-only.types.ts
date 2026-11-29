/** The local-only state of the turn the current async chain belongs to. */
export type LocalOnlyTurn = {
  /** Cloud models that may still ANSWER (never review or help): keys from `localOnlyTargetKey`. */
  allowedAnswerTargets: ReadonlySet<string>;
};

export type LocalOnlyTarget = { provider: string; model: string };
