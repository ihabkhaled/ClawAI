/**
 * Why a run ended as FAILED, as the viewer is told. Stored in `live_processing_runs.failure_code`, sent with the
 * `FAILED` status (heartbeat and stream). A category only: never a file name, a link, a signature or a host.
 */
export enum LiveRunFailureCode {
  /** No more specific reason (also every row written before the reasons existed). */
  FAILED = 'FAILED',
  /** The recording is over the download limit or what the safety scan takes. */
  RECORDING_TOO_LARGE = 'LIVE_RECORDED_TOO_LARGE',
  /** The safety scan refused it. */
  MEDIA_REJECTED = 'LIVE_MEDIA_REJECTED',
  /** Not audio or video the server can read. */
  MEDIA_UNUSABLE = 'LIVE_MEDIA_UNUSABLE',
  /** The safety scan gave no verdict for the whole ceiling, so nothing was read. */
  SCAN_UNAVAILABLE = 'LIVE_SCAN_UNAVAILABLE',
  /** The stream or the video could not be read from its platform. */
  SOURCE_UNREACHABLE = 'LIVE_SOURCE_UNREACHABLE',
}
