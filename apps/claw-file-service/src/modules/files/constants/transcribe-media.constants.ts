// ADR-251 — speech to text of ONE recording a user linked in a research request
// (`POST /internal/files/transcribe-media`). Declaration ownership: rules/12.
//
// Design record: the PLATFORM pays; no user wallet hold exists on this route. It reuses the ranked
// provider walk (`TranscriptionManager#runCandidates`, `platformPaid`), the ffmpeg audio-track
// extraction of the video path and its timestamped instruction. It adds no provider. The caller
// (research-service) states its own seconds and money caps and books the returned cost in its
// research cost ledger; this service books it only when the caller hung up before the reply.

/** Largest decoded file: 20 MiB. Audio sent to a provider stays under the 12 MB transcription cap. */
export const TRANSCRIBE_MEDIA_MAX_BYTES = 20 * 1024 * 1024;
export const TRANSCRIBE_MEDIA_MAX_BASE64_LENGTH = Math.ceil(TRANSCRIBE_MEDIA_MAX_BYTES / 3) * 4;
/** Hard ceiling of the seconds a caller may allow. */
export const TRANSCRIBE_MEDIA_MAX_SECONDS = 900;
/** Hard ceiling of the money cap a caller may state ($0.50). */
export const TRANSCRIBE_MEDIA_MAX_COST_MICRO_USD = 500_000;
/** Recordings one replica reads at once (each holds the bytes and may run ffmpeg). */
export const TRANSCRIBE_MEDIA_MAX_CONCURRENT = 2;
/** How long the caller waits when it states nothing (`x-caller-timeout-ms`). */
export const TRANSCRIBE_MEDIA_CALLER_TIMEOUT_MS = 150_000;
/** The service-scoped "user" of the walk: it never names a wallet. */
export const TRANSCRIBE_MEDIA_PLATFORM_USER = 'platform:research';
export const TRANSCRIBE_MEDIA_LABEL_PREFIX = 'research-media';
/** `transcription_platform_costs.surface` of a call research-service could no longer book. */
export const TRANSCRIBE_MEDIA_LEDGER_SURFACE = 'RESEARCH_MEDIA';
