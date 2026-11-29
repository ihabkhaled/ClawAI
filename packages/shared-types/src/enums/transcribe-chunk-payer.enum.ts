/**
 * Which product the platform pays a file-service `transcribe-chunk` call for. A caller picks one of
 * these names; it never names a user or a wallet, and neither value takes a PAYG hold.
 */
export enum TranscribeChunkPayer {
  /** Live Intelligence (ADR-221). The default, so an older caller needs no change. */
  LIVE_INTELLIGENCE = 'live-intelligence',
  /** Highlight Studio: live-service reads a recorded video's speech. */
  HIGHLIGHT_STUDIO = 'highlight-studio',
}
