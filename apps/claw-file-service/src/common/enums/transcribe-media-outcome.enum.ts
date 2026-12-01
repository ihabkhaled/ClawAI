/** `POST /internal/files/transcribe-media` `outcome` (ADR-251). research-service mirrors it. */
export enum TranscribeMediaOutcome {
  TRANSCRIBED = 'TRANSCRIBED',
  NO_SPEECH = 'NO_SPEECH',
  /** Refused before any provider call: nothing was spent. */
  REFUSED = 'REFUSED',
  /** A provider was called and nothing usable came back; `costMicroUsd` is what it billed. */
  FAILED = 'FAILED',
}
