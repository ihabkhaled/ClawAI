import { ResearchCatalogProbeRunStatus } from '@/enums/research-catalog-probe-run-status.enum';

/** research-service admin routes of the catalogue tools (guarded by RESEARCH_PROVIDERS_MANAGE). */
export const RESEARCH_CATALOG_IMPORT_PATH = '/research/catalog/sources/import';
export const RESEARCH_CATALOG_PROBE_RUN_BASE = '/research/catalog/probe-runs';
export const RESEARCH_READING_BLOCK_BASE = '/research/reading-blocks';

export const RESEARCH_CATALOG_PROBE_RUN_QUERY_KEY = 'researchCatalogProbeRuns';
export const RESEARCH_READING_BLOCK_QUERY_KEY = 'researchReadingBlocks';

/** Mirrors the server's `CATALOG_IMPORT_MAX_ROWS`: more rows are refused there, so the preview says so first. */
// invariant(wire): the server refuses more rows per request.
export const RESEARCH_CATALOG_IMPORT_MAX_ROWS = 500;
/** The largest paste or file the screen reads (characters); the server scans and bounds it again. */
export const RESEARCH_CATALOG_IMPORT_MAX_CHARS = 5_000_000;
/** What the screen calls a run and the vantage point when the pasted lines carry none. */
export const RESEARCH_CATALOG_IMPORT_VANTAGE = 'admin-upload';
export const RESEARCH_CATALOG_IMPORT_FILE_TYPES =
  '.json,.jsonl,.ndjson,.txt,application/json,text/plain';

/** The progress is looked at every 5 seconds, for at most one hour, then the admin refreshes by hand. */
// invariant(wire): a polling cadence for a status read, not a business number.
export const RESEARCH_CATALOG_PROBE_RUN_POLL_MS = 5_000;
// invariant(wire): the bound that stops the polling (no infinite polling).
export const RESEARCH_CATALOG_PROBE_RUN_POLL_MAX_MS = 3_600_000;
export const RESEARCH_CATALOG_PROBE_RUN_ACTIVE_STATUSES: readonly ResearchCatalogProbeRunStatus[] =
  [ResearchCatalogProbeRunStatus.QUEUED, ResearchCatalogProbeRunStatus.RUNNING];

export const RESEARCH_CATALOG_HTTP_TOO_LARGE = 413;
export const RESEARCH_CATALOG_HTTP_REFUSED = 422;
export const RESEARCH_CATALOG_HTTP_UNAVAILABLE = 503;
export const RESEARCH_READING_BLOCK_HTTP_CONFLICT = 409;
export const RESEARCH_READING_BLOCK_EMPTY_FORM = { domain: '', reason: '', reference: '' };
