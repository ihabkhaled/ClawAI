/** How one automatic suspension stands now (derived from the row, never stored). */
export enum AbuseSuspensionState {
  /** Not lifted and not yet ended: the account is still refused. */
  ACTIVE = 'ACTIVE',
  /** An administrator lifted it before it ended. */
  LIFTED = 'LIFTED',
  /** It ran to its end. */
  SERVED = 'SERVED',
}
