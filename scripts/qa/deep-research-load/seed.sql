-- Throwaway load-test database only. Mirrors production job limits; 11 search engines like production's 11 search rows.
INSERT INTO research_job_configs (id, enabled, "maxConcurrentJobs", "maxQueuedJobs", "maxActiveJobsPerUser", "platformJobsPerDay", "searchIntervalMs", "updatedAt")
VALUES ('default', true, 3, 30, 1, 2000, 200, now())
ON CONFLICT (id) DO UPDATE SET enabled = true, "maxConcurrentJobs" = 3, "maxQueuedJobs" = 30, "platformJobsPerDay" = 2000, "platformMonthlyBudgetMicroUsd" = NULL;
UPDATE search_providers SET enabled = false;
INSERT INTO search_providers (id, kind, name, "baseUrl", enabled, status, priority, "updatedAt")
SELECT 'rlt-e' || n, 'SEARXNG', 'Mock engine ' || n, 'http://searx:8080/e' || n, true, 'ACTIVE', n, now()
FROM generate_series(1, 11) AS n;
INSERT INTO tunable_settings (id, key, value, version) VALUES
  ('rlt1', 'research.deepHandover.enabled', 'false', 1),
  ('rlt2', 'research.deepWorker.jobsAtOnce', '3', 1),
  ('rlt3', 'research.deepWorker.loadPausePercent', '1000', 1),
  ('rlt4', 'research.deepWorker.headlessPageSharePercent', '100', 1),
  ('rlt5', 'research.deepAdmission.startsPerUserPerDay', '100', 1),
  ('rlt6', 'research.deepAdmission.defaultMaxQueries', '6', 1),
  ('rlt7', 'research.deepAdmission.defaultMaxPages', '10', 1),
  ('rlt8', 'research.deepAdmission.defaultMaxMinutes', '60', 1),
  ('rlt9', 'research.deepFree.gdeltEnabled', 'false', 1),
  ('rlt10', 'research.deepFree.marginaliaEnabled', 'false', 1),
  ('rlt11', 'research.deepFree.commonCrawlEnabled', 'false', 1),
  ('rlt12', 'research.deepFree.waybackEnabled', 'false', 1),
  ('rlt13', 'research.deepDiscovery.resultsPerPage', '20', 1)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
INSERT INTO tunable_settings (id, key, value, version) VALUES ('st1','research.deepAdmission.admissionStaleSeconds','60',1),('st2','research.deepAdmission.settlementRetrySeconds','10',1),('st3','research.deepAdmission.settlementBatch','200',1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
