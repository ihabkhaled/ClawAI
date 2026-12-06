import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernanceEn: ResearchGovernanceLocaleTranslation = {
  title: 'Research budgets',
  description:
    'How deep research may go, what each plan may spend, what it cost and how the search providers are doing.',
  loadFailed: 'Could not load the research settings.',
  saved: 'Saved.',
  saving: 'Saving…',
  saveSettings: 'Save depth and prices',
  levelName: 'Level {level}',
  errors: {
    invalid:
      'Check the numbers. A deeper level cannot have fewer queries or pages than the one before it.',
    saveFailed: 'Could not save that change. Try again.',
  },
  depth: {
    title: 'Depth levels',
    description:
      'What one research run may do at each level. Levels 4 and 5 are the deep levels: each such run counts against the monthly deep runs of the plan.',
    level5: 'Allow level 5',
    level5Hint: 'Off by default. While off, level 5 runs as level 4 for everyone, admins included.',
    speech: 'Transcribe linked audio and video',
    speechHint:
      'When a user links an audio or video file, research may read it with speech to text. You pay for it, the user is not charged. Limits: 10 minutes and 20 MB per file, $0.15 per file and $1 per day for everyone together, and the minutes of the plan above.',
    platformContent: 'Read public pages of known platforms',
    platformContentHint:
      "When a user links a public page of a supported platform, or research finds one, it is read through the platform's own adapter. Off: those pages are read like any other page.",
    fallback: 'Deepest level for a plan with no limits below',
    queries: 'Queries',
    pages: 'Pages',
    reset: 'Restore the built-in levels',
  },
  prices: {
    title: 'Estimated prices',
    description:
      'Your estimate of what one call costs, in US dollars. Cost figures and money budgets use these numbers; they are not provider invoices. Empty means free.',
    search: '{provider} search call (USD)',
    platform: 'Platform API call (USD)',
    fetch: 'Page fetch (USD)',
    extract: 'Page extraction (USD)',
    claimCheckDailyCap: 'Source comparison model: daily platform limit (USD, 0 = off)',
  },
  plans: {
    title: 'Limits per plan',
    description:
      'Deepest level, deep runs per user each month, and an optional monthly research budget per user. Once a budget is spent, that user gets quick lookups only until the next month. A research turn can use one run per round.',
    maxDepth: 'Deepest level',
    deepRuns: 'Deep runs per month',
    mediaMinutes: 'Linked media minutes per month',
    budget: 'Budget per month (USD, empty = none)',
    remove: 'Remove the limits of {plan}',
    add: 'Add a plan',
    empty: 'No plan has its own limits yet.',
    needsPlanAccess: 'Adding a plan needs permission to manage plans.',
  },
  costs: {
    title: 'Research cost',
    description:
      'Calls that delivered, and their estimated cost. Months and days are counted in UTC.',
    byUser: 'By user',
    byThread: 'By Thread',
    window: 'Period',
    lastDays: 'Days: {days}',
    loadFailed: 'Could not load the research cost.',
    empty: 'No research in this period.',
    noPrices: 'No price is set, so every estimate is zero. Call counts are still exact.',
    totals:
      'Runs: {runs} · Deep runs: {deepRuns} · Search calls: {searches} · Pages read: {pages} · Estimated cost: {estimate}',
    owner: 'User {user}',
    jobRef: 'Background job {ref}',
    col: {
      user: 'User',
      thread: 'Thread or job',
      runs: 'Runs',
      deepRuns: 'Deep runs',
      searches: 'Search calls',
      pages: 'Pages',
      estimate: 'Estimated cost',
    },
  },
  health: {
    title: 'Search provider health',
    description:
      'Counts since research-service last started. History over time is on the research dashboard in Grafana.',
    refresh: 'Refresh',
    loadFailed: 'Could not load provider health.',
    empty: 'No search providers are configured.',
    breakerOpen: 'Paused after failures',
    on: 'On',
    off: 'Off',
    noCalls: 'No calls yet',
    col: {
      name: 'Provider',
      state: 'State',
      ok: 'Succeeded',
      failed: 'Failed',
      timeout: 'Timed out',
      skipped: 'Skipped',
      failureRate: 'Failure rate',
    },
  },
};
