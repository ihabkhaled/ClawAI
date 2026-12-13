/** Which of the pinned policy's two optional speech chains a speech call prefers. */
export enum HighlightSpeechChain {
  /** The whole video (TRANSCRIBE). */
  SPEECH = 'speech',
  /** One chosen clip, heard again for its captions. */
  SPEECH_CLIP = 'speechClip',
}
