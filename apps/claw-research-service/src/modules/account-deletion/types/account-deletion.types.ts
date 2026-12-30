/** What a batch removal reports, the shape of a Prisma `deleteMany` result. */
export type BatchCount = { count: number };

export type AccountDeletionCounts = {
  claimEvidence: number;
  claims: number;
  sources: number;
  runs: number;
  jobSources: number;
  jobCharges: number;
  jobs: number;
  crawlPages: number;
  crawlRuns: number;
  searchRuns: number;
  fetchJobs: number;
  /** Ledger rows kept for the budget sums, with every personal identifier removed. */
  costEntriesAnonymised: number;
  mediaTranscriptionsAnonymised: number;
  /** Admin settings rows whose "last edited by" named the user. */
  settingStamps: number;
};
