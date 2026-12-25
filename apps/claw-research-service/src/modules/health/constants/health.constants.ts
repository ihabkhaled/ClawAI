/** `services.<key>` of the deep research worker in research-service `/health`; health-service's row name is `research-worker`. */
export const DEEP_WORKER_HEALTH_KEY = 'deepWorker';

/** `services.<key>` of the headless browser container; health-service's row name is `research-browser`. */
export const RESEARCH_BROWSER_HEALTH_KEY = 'researchBrowser';
export const RESEARCH_BROWSER_HOST = 'research-browser';
// invariant(security): hard bound on one TCP connect so a wedged container cannot hold /health open
export const RESEARCH_BROWSER_PROBE_TIMEOUT_MS = 2_000;
