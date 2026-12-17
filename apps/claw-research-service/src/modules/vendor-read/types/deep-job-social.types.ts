/** The request Deep research makes once per job (the shape of its `DeepJobSocialSearchPort`). */
export type DeepJobSocialAdapterRequest = {
  jobId: string;
  query: string;
  languages: readonly string[];
  /** Money left under the job's cap (null: no cap). The search stays within it. */
  budgetMicroUsd?: number | null;
};

/** What it gets back: ordinary results with their platform, and what the vendors charged for them. */
export type DeepJobSocialAdapterOutcome = {
  results: ReadonlyArray<{
    url: string;
    title: string;
    snippet: string | null;
    publishedAt: string | null;
    platform: string;
  }>;
  costMicroUsd: number;
};
