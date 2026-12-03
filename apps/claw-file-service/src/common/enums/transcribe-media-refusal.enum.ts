/** Wire `reason` of a recording that gave no transcript (ADR-251). */
export enum TranscribeMediaRefusal {
  UNSUPPORTED = 'UNSUPPORTED',
  TOO_LARGE = 'TOO_LARGE',
  UNREADABLE = 'UNREADABLE',
  TOO_LONG = 'TOO_LONG',
  NO_AUDIO_TRACK = 'NO_AUDIO_TRACK',
  /** No transcription model fits under the caller's money cap (an unpriced model never does). */
  COST_CAP = 'COST_CAP',
  NO_PROVIDER = 'NO_PROVIDER',
  BUSY = 'BUSY',
  /** The provider's content policy refused this audio. */
  BLOCKED = 'BLOCKED',
  PROVIDER_FAILED = 'PROVIDER_FAILED',
  /** The security pipeline (name, magic bytes, ClamAV) refused the bytes (ADR-262). Nothing was parsed or spent. */
  REJECTED = 'REJECTED',
  /** The virus scanner could not be reached, so the bytes were not accepted (ADR-262). A retry may work. */
  SCANNER_UNAVAILABLE = 'SCANNER_UNAVAILABLE',
}
