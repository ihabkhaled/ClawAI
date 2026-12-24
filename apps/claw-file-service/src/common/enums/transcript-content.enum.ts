/** What a speech-to-text answer holds once sound tags and bracketed time marks are set aside. */
export enum TranscriptContent {
  /** At least one letter. */
  WORDS = 'WORDS',
  /** Digits and punctuation only: a phone number read aloud, or invented time marks. */
  NUMBERS = 'NUMBERS',
  /** Only tags, time marks, note signs or punctuation. */
  NOTHING = 'NOTHING',
}
