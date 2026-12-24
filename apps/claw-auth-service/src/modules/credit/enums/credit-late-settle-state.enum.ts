export enum CreditLateSettleState {
  /** Told to auth-service and not yet booked; the next try, from the meter or the sweep, finishes it. */
  PENDING = 'PENDING',
  /** The whole charge is on the ledger. */
  BOOKED = 'BOOKED',
  /** The wallet held less than the charge: what it held was booked, the rest is shown to the admin. */
  SHORT = 'SHORT',
}
