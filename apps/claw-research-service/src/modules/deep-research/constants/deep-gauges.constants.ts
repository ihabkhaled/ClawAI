// invariant(wire): a snapshot younger than this is served as it is; Prometheus scrapes every 15 s, so one read serves two scrapes.
export const DEEP_GAUGES_MAX_AGE_MS = 30_000;

// invariant(wire): the window of the K1-K3 ratio gauges, in days; the same as the 7-day alert windows.
export const DEEP_GAUGES_RATIO_DAYS = 7;

// invariant(wire): unit conversions.
export const DEEP_GAUGES_MS_PER_MINUTE = 60_000;
export const DEEP_GAUGES_MS_PER_HOUR = 3_600_000;

/**
 * Database-backed gauges of Deep research, served by the API process. The research worker has no HTTP server, so its
 * counters could never be scraped; these read the same facts from the database at scrape time.
 */
export const DEEP_GAUGE_NAMES = {
  waiting: 'claw_research_deep_jobs_waiting',
  running: 'claw_research_deep_jobs_running',
  writing: 'claw_research_deep_jobs_writing',
  oldestQueuedSeconds: 'claw_research_deep_oldest_queued_seconds',
  oldestDueSeconds: 'claw_research_deep_oldest_due_seconds',
  oldestUnsettledSeconds: 'claw_research_deep_oldest_unsettled_seconds',
  unknownPriceRule: 'claw_research_deep_jobs_unknown_price_rule',
  providersOutOfCredit: 'claw_research_search_providers_out_of_credit',
  databaseSizeBytes: 'claw_research_database_size_bytes',
  pagesAttempted7d: 'claw_research_deep_pages_attempted_7d',
  searchesSent7d: 'claw_research_deep_searches_sent_7d',
  jobsEnded7d: 'claw_research_deep_jobs_ended_7d',
  k1PageSuccess7d: 'claw_research_deep_k1_page_success_ratio_7d',
  k2SearchSuccess7d: 'claw_research_deep_k2_search_success_ratio_7d',
  k3JobSuccess7d: 'claw_research_deep_k3_job_success_ratio_7d',
  stuckJobs: 'claw_research_deep_jobs_stuck',
  overspentJobs: 'claw_research_deep_jobs_overspent',
  underSuccessLineJobs: 'claw_research_deep_jobs_under_success_line',
  platformFaultRefunds: 'claw_research_deep_jobs_refunded_our_fault',
  gaugesOk: 'claw_research_deep_gauges_ok',
} as const;

export const DEEP_GAUGE_HELP: Readonly<Record<keyof typeof DEEP_GAUGE_NAMES, string>> = {
  waiting: 'Deep research jobs waiting for a worker.',
  running: 'Deep research jobs a worker is running.',
  writing: 'Deep research jobs whose report is being written.',
  oldestQueuedSeconds: 'Seconds the oldest waiting job has waited; absent while nothing waits.',
  oldestDueSeconds:
    'Seconds the oldest running job has been due again with no live worker lease (a worker that died or stopped ticking); absent while none.',
  oldestUnsettledSeconds:
    'Seconds since the oldest ended job that still owes its count and price to auth-service ended; absent while none.',
  unknownPriceRule:
    'Unsettled jobs of a price rule this image does not run; they wait for a newer image.',
  providersOutOfCredit: 'Search provider rows a vendor reported out of credit.',
  databaseSizeBytes: 'Size of the research database.',
  pagesAttempted7d: 'Deep research pages attempted by jobs created in the last 7 days.',
  searchesSent7d: 'Deep research searches sent by jobs created in the last 7 days.',
  jobsEnded7d: 'Deep research jobs created in the last 7 days that ended on their own account.',
  k1PageSuccess7d: 'K1, pages read over pages attempted, 7 days; absent without data.',
  k2SearchSuccess7d: 'K2, searches answered over searches sent, 7 days; absent without data.',
  k3JobSuccess7d: 'K3, jobs delivered over jobs ended, 7 days; absent without data.',
  stuckJobs: 'Jobs not ended that stopped moving or passed their lifetime or answer deadline.',
  overspentJobs:
    'Jobs of the alert window whose cost passed their limit, or with a call billed above its hold.',
  underSuccessLineJobs: 'Jobs delivered in the alert window under the success line.',
  platformFaultRefunds:
    'Jobs ended in the alert window whose count and price went back because of the platform.',
  gaugesOk: '1 when the last read of these gauges worked, 0 when it failed.',
};
