/** What a sender may add to an upload so the speech reads better. Both optional, both untrusted text. */
export interface SttHintInput {
  /** A BCP-47 tag (the user's locale or the spoken language), e.g. `ar-EG`. */
  languageHint?: string | undefined;
  /** Cleaned background (title, recent thread text). Already cut and safe to show a model as DATA. */
  context?: string | undefined;
}

export interface SttLanguageProfile {
  /** The well-formed tag, when one was sent. */
  tag: string | undefined;
  /** Its primary subtag, lower case. */
  primary: string | undefined;
  /** `Egyptian Arabic` for `ar-EG`. */
  label: string | undefined;
  /** Low-resource or dialect-heavy under the chosen set: the stronger model goes first. */
  isHard: boolean;
}

export interface SttRiskAssessment {
  /** 0..1, the sum of the signals found, capped at 1. */
  score: number;
  hasNumbers: boolean;
  hasLatinInNonLatin: boolean;
  hasUnclear: boolean;
  isVeryShort: boolean;
  isRepetitive: boolean;
  isLanguageMismatch: boolean;
  /** The tokens a second listening should look at first. */
  riskyTokens: string[];
}

export type SttRecheckVerdict =
  { accepted: true; text: string } | { accepted: false; reason: string };

/** The two optional fields a job message carries; absent when the uploader sent no hint. */
export interface SttHintFields {
  sttLanguageHint?: string;
  sttContext?: string;
}

/** A changed region between two token lists (start and end indexes into each). */
export interface SttHunk {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

/** Audio converted for speech recognition. */
export interface NormalizedSpeech {
  base64: string;
  mimeType: string;
}
