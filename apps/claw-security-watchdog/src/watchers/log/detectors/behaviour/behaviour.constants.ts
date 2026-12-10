/** Per-source state of the behaviour detectors is capped at this many addresses. */
export const MAX_TRACKED_SOURCES = 5_000;
/** A remembered path is cut here: it is typed by whoever sent it. */
export const MAX_PATH_KEY = 200;
/** How many paths an event lists as examples. */
export const MAX_SAMPLE_PATHS = 10;

/** A browser tab left open across a deployment asks for many build files that are gone. */
export const SWEEP_IGNORED_PREFIX = '/_next/static/';

export const ORDINARY_METHODS: ReadonlySet<string> = new Set([
  'GET',
  'HEAD',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'OPTIONS',
]);
export const METHOD_ANOMALY_REPEAT_MS = 10 * 60_000;
/** This many rejected, unlogged requests from one address within the window above are reported. */
export const REJECTED_REQUEST_THRESHOLD = 3;

export const API_PREFIX = '/api/';
