/**
 * `services.<key>` of live-service `/health` for the two processes that only this service can see; health-service's
 * rows are `video-downloader` and `highlight-worker` (a contract test on each side pins the names).
 */
export const VIDEO_DOWNLOADER_HEALTH_KEY = 'videoDownloader';
export const HIGHLIGHT_WORKER_HEALTH_KEY = 'highlightWorker';

// invariant(security): hard bound on one call to an internal endpoint so a wedged container cannot hold /health open
export const VIDEO_DOWNLOADER_PING_TIMEOUT_MS = 2_000;
