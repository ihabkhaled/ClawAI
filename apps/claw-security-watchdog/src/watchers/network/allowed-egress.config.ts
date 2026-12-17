import type { EgressAllowRule } from './types';

/**
 * Services allowed to originate outbound (public-internet-bound) connections.
 *
 * Cross-referenced against `context/service-catalog.md` and
 * `context/load-bearing-facts.md` (checked 2026-12-05):
 *  - `claw-connector-service` calls the cloud LLM providers directly.
 *  - `claw-research-service` calls SerpAPI and Gemini grounding (rules/50); `claw-research-worker`
 *    (the same image, deep research jobs) makes the same calls.
 *  - `claw-workspace-service` runs the Drive/OneDrive/SharePoint adapters
 *    (`context/upload-entry-points.md` #20).
 *  - `claw-auth-service` sends outbound contact email.
 *  - `claw-health-service` sends the scanner-down operator alert email (ADR-268).
 *  - `highlight-egress` is the *only* route out for `highlight-worker`
 *    (`HIGHLIGHT_EGRESS_URL`, docs/06-data/environment-variables.md); the worker
 *    container itself has no route out and must never appear here.
 *
 * Everything else — chat, routing, memory, file, audit, ollama, client-logs,
 * payment, agent, image, live, ... — is internal-only. An outbound connection
 * from one of those is treated as an anomaly by `detectOutboundAnomalies`.
 */
export const ALLOWED_EGRESS_SERVICES: readonly EgressAllowRule[] = [
  { containerPattern: 'claw-connector-service', reason: 'calls the cloud LLM providers' },
  { containerPattern: 'claw-research-service', reason: 'SerpAPI + Gemini grounding (rules/50)' },
  {
    containerPattern: 'claw-research-worker',
    reason: 'deep research jobs: the same searches and page reads as research-service (rules/50)',
  },
  {
    containerPattern: 'claw-workspace-service',
    reason: 'Drive/OneDrive/SharePoint upload adapters',
  },
  { containerPattern: 'claw-auth-service', reason: 'outbound contact email' },
  {
    containerPattern: 'claw-health-service',
    reason: 'scanner-down operator alert email (ADR-268)',
  },
  { containerPattern: 'highlight-egress', reason: 'sole egress proxy for highlight-worker' },
  { containerPattern: 'scraper-egress', reason: 'sole egress proxy for the scraping sidecars' },
];
