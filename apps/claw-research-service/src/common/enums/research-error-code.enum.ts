/**
 * Canonical error codes emitted by the research service. Every
 * BusinessException thrown from this service should use one of these
 * codes so callers (chat, frontend, audit) can switch on a stable
 * taxonomy instead of parsing strings.
 *
 * Grouped by failure domain:
 *   - PROVIDER_*: search/scrape/clone provider registry problems
 *   - SEARCH_*:   search execution problems
 *   - FETCH_*:    web fetch problems
 *   - SCRAPE_*:   structured extraction problems
 *   - CLONE_*:    repo-clone/analysis problems
 *   - WORKFLOW_*: orchestration problems
 *   - CONTENT_*:  prompt-injection / secret-pattern flags
 *   - DOMAIN_*:   allowlist/blocklist enforcement
 *   - SECURITY_*: SSRF and related URL safety
 *   - CONFIG_*:   provider config validation / uniqueness
 */
export enum ResearchErrorCode {
  // Provider registry
  PROVIDER_NOT_FOUND = 'PROVIDER_NOT_FOUND',
  PROVIDER_DISABLED = 'PROVIDER_DISABLED',
  PROVIDER_AUTH_FAILED = 'PROVIDER_AUTH_FAILED',
  PROVIDER_UNAVAILABLE = 'PROVIDER_UNAVAILABLE',
  PROVIDER_RATE_LIMITED = 'PROVIDER_RATE_LIMITED',
  PROVIDER_DAILY_CAP_REACHED = 'PROVIDER_DAILY_CAP_REACHED',
  NO_ENABLED_PROVIDER = 'NO_ENABLED_PROVIDER',
  ADAPTER_NOT_IMPLEMENTED = 'ADAPTER_NOT_IMPLEMENTED',
  UNSUPPORTED_PROVIDER = 'UNSUPPORTED_PROVIDER',

  // Search
  SEARCH_FAILED = 'SEARCH_FAILED',
  SEARCH_TIMEOUT = 'SEARCH_TIMEOUT',

  // Fetch
  FETCH_FAILED = 'FETCH_FAILED',
  FETCH_TIMEOUT = 'FETCH_TIMEOUT',
  FETCH_URL_BLOCKED = 'FETCH_URL_BLOCKED',
  /** robots.txt disallows this URL for ClawAI-ResearchBot — refused, no strategy ran. */
  FETCH_ROBOTS_DISALLOWED = 'FETCH_ROBOTS_DISALLOWED',
  /** The per-site speed limit for user links is full; nothing was fetched or billed. */
  FETCH_HOST_BUSY = 'FETCH_HOST_BUSY',

  // Scrape
  SCRAPE_FAILED = 'SCRAPE_FAILED',
  SCRAPE_UNSUPPORTED_PROFILE = 'SCRAPE_UNSUPPORTED_PROFILE',

  // Clone (reserved for Session 2)
  CLONE_FAILED = 'CLONE_FAILED',
  CLONE_UNSUPPORTED_HOST = 'CLONE_UNSUPPORTED_HOST',

  // Workflow
  WORKFLOW_NOT_IMPLEMENTED = 'WORKFLOW_NOT_IMPLEMENTED',
  INVALID_INTENT = 'INVALID_INTENT',

  // Content safety
  CONTENT_INJECTION_DETECTED = 'CONTENT_INJECTION_DETECTED',
  SECRET_REDACTED = 'SECRET_REDACTED',

  // Domain policy
  DOMAIN_BLOCKED = 'DOMAIN_BLOCKED',
  /** A catalogue-wide probe is already queued or running; only one runs at a time. */
  PROBE_RUN_ACTIVE = 'PROBE_RUN_ACTIVE',
  DOMAIN_NOT_ALLOWED = 'DOMAIN_NOT_ALLOWED',

  // SSRF / URL safety
  UNSAFE_URL = 'UNSAFE_URL',

  // Provider config
  NAME_TAKEN = 'NAME_TAKEN',
  CONFIG_INVALID = 'CONFIG_INVALID',
  /** A body the scanner judged not clean (rule 73). */
  UPLOAD_REJECTED = 'UPLOAD_REJECTED',
  /** The scanner gave no verdict (down, unsure): the body is refused, never let through. */
  ANTIVIRUS_UNAVAILABLE = 'ANTIVIRUS_UNAVAILABLE',
  /** A saved key never follows a base URL to another host: the request must bring a new key (or clear it). */
  SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST = 'SEARCH_PROVIDER_KEY_REQUIRED_FOR_NEW_HOST',

  // Runtime crawl (user-scoped, plan-gated; ADR-143)
  PLAN_FEATURE_DISABLED = 'PLAN_FEATURE_DISABLED',
  /** A Deep research job's own money cap refused one of its calls; never reaches a client. */
  JOB_MONEY_REFUSED = 'JOB_MONEY_REFUSED',
  ENTITLEMENTS_UNAVAILABLE = 'ENTITLEMENTS_UNAVAILABLE',
  RUNTIME_CRAWL_DISABLED = 'RUNTIME_CRAWL_DISABLED',
  RUNTIME_CRAWL_CONCURRENCY_EXCEEDED = 'RUNTIME_CRAWL_CONCURRENCY_EXCEEDED',
  RUNTIME_CRAWL_DAILY_BUDGET_EXCEEDED = 'RUNTIME_CRAWL_DAILY_BUDGET_EXCEEDED',
  RUNTIME_CRAWL_DAILY_RUNS_EXCEEDED = 'RUNTIME_CRAWL_DAILY_RUNS_EXCEEDED',
  RUNTIME_CRAWL_NO_PAGES_READ = 'RUNTIME_CRAWL_NO_PAGES_READ',
  RUNTIME_CRAWL_TIMEOUT = 'RUNTIME_CRAWL_TIMEOUT',
  RUNTIME_CRAWL_INTERRUPTED = 'RUNTIME_CRAWL_INTERRUPTED',
  RUNTIME_CRAWL_FAILED = 'RUNTIME_CRAWL_FAILED',
}
