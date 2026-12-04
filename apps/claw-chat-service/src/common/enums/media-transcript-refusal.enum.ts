/** Why a downloaded recording has no transcript: the user's credit. Shown to the user as a translated sentence. */
export enum MediaTranscriptRefusal {
  /** The credit cannot cover the transcription. */
  NO_CREDIT = 'NO_CREDIT',
  /** The credit check could not run, so nothing paid was started. */
  CREDIT_CHECK_UNAVAILABLE = 'CREDIT_CHECK_UNAVAILABLE',
}
