/** Where the day's vendor spend figure on the dashboard came from. */
export enum DeepVendorSpendSource {
  /** The sum of the jobs' own `vendorCostMicroUsd` since UTC midnight. */
  JOBS_LEDGER = 'JOBS_LEDGER',
  /** The live day counter of the vendor read slice. */
  LIVE_COUNTER = 'LIVE_COUNTER',
}
