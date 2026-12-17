/** What chat research may select: a plain search row, never a job-only one. */
export const CHAT_REACHABLE = {
  deepResearchOnly: false,
  purpose: 'SEARCH',
  kind: { not: 'ACTOR_RUN' },
} as const;
