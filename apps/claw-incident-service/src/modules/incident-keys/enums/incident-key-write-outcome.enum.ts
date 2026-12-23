/** What a key write did. The service turns each into its fixed answer. */
export enum IncidentKeyWriteOutcome {
  STORED = 'STORED',
  /** The account already holds the most active keys. */
  LIMIT_REACHED = 'LIMIT_REACHED',
  /** The public key is already stored, by this account or any other: never told which. */
  CONFLICT = 'CONFLICT',
  /** The key to replace is unknown, foreign or no longer active: never told which. */
  NOT_ACTIVE = 'NOT_ACTIVE',
}
