export enum FixRequestResultOutcome {
  PREPARED = 'PREPARED',
  FAILED = 'FAILED',
}

/** What a reviewer may decide. REVIEWED means "a person accepted the diff"; landing it stays a manual step. */
export enum FixReviewDecision {
  REVIEWED = 'REVIEWED',
  REJECTED = 'REJECTED',
}
