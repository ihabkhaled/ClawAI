// The `video-downloader` container: yt-dlp runs there, away from live-service's secrets. It holds no
// credential, and its one network has no route out and no other member than live-service.

/**
 * DI token of the downloader (a `YtdlpRemoteTarget`). Absent: yt-dlp runs in this process's own
 * container (the highlight worker, which is already isolated, and a host run without the sidecar).
 */
export const YTDLP_REMOTE_TARGET = Symbol('YTDLP_REMOTE_TARGET');

export const YTDLP_RUNNER_LISTEN_HOST = '0.0.0.0';
/** The compose files' YTDLP_RUNNER_URL and healthcheck name this port. */
export const YTDLP_RUNNER_PORT = 8099;
export const YTDLP_RUNNER_RUN_PATH = '/run';
export const YTDLP_RUNNER_HEALTH_PATH = '/health';
/** Runs at once. live-service has its own, lower limits; this one only bounds the container. */
export const YTDLP_RUNNER_MAX_CONCURRENT = 8;
/** A request carries the arguments and at most one metadata file (`--load-info-json`). */
export const YTDLP_RUNNER_MAX_REQUEST_BYTES = 32 * 1024 * 1024;
export const YTDLP_RUNNER_MAX_ARGS = 128;
export const YTDLP_RUNNER_MAX_ARG_CHARS = 16_384;
/** The last lines of stderr sent back; callers keep only the error lines. */
export const YTDLP_RUNNER_MAX_STDERR_LINES = 400;
export const YTDLP_RUNNER_MAX_FILES = 16;
/** Everything one run may hand back. Above the recorded download's own --max-filesize. */
export const YTDLP_RUNNER_MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
/** After the run's own timeout: the time to send the files back. */
export const YTDLP_RUNNER_TRANSFER_GRACE_MS = 5 * 60_000;

/** Scratch left by a killed run (yt-dlp's unpacked files); older than the longest run is safe to drop. */
export const YTDLP_RUNNER_STALE_MS = 60 * 60_000;
export const YTDLP_RUNNER_SWEEP_MS = 15 * 60_000;

export const YTDLP_PATHS_ARG = '--paths';
export const YTDLP_INFO_ARG = '--load-info-json';
export const YTDLP_RUNNER_WORK_PREFIX = 'ytdlp-run-';
/** What a run leaves in the scratch folder: its own folder, and the packed binary's unpacked files. */
export const YTDLP_RUNNER_SCRATCH_PREFIXES: readonly string[] = [YTDLP_RUNNER_WORK_PREFIX, '_MEI'];
/** Half-written files and yt-dlp's resume notes never travel. */
export const YTDLP_RUNNER_SKIPPED_FILE_PATTERN = /\.(?:part|ytdl|temp)$/u;
