/** Where the audio of a transcription job came from (metrics label). */
export enum TranscriptionMetricSource {
  /** A voice note or audio file the user uploaded. */
  UPLOAD = 'UPLOAD',
  /** A video's extracted audio track. */
  VIDEO_AUDIO = 'VIDEO_AUDIO',
  /** The stateless billed read (`POST /files/transcribe-text`): nothing is stored. */
  READ = 'READ',
  /** ADR-221 — a platform-paid Live Intelligence chunk (`/internal/files/transcribe-chunk`). */
  LIVE_CHUNK = 'LIVE_CHUNK',
  /** A platform-paid Highlight Studio chunk (the same route, its own payer). */
  HIGHLIGHT_CHUNK = 'HIGHLIGHT_CHUNK',
  /** A platform-paid recording a user linked in research (`/internal/files/transcribe-media`). */
  RESEARCH_MEDIA = 'RESEARCH_MEDIA',
}
