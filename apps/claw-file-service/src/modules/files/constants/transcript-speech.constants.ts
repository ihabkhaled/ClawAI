// Telling a real transcript from one a model made up over silence or music.

/** `[00:02]`, `(1:02:03)`: the time mark the video instruction asks every line to start with. */
export const TRANSCRIPT_BRACKET_TIME_MARK = /[[(]\d{1,2}:[\d:]{2,5}[\])]/gu;

/** `[Music]`, `(applause)`, `[[lang:ar]]`: bracketed, without a digit, so `(555) 123` is kept. */
export const TRANSCRIPT_SOUND_TAG = /\[{1,2}[^\]\p{Nd}]{1,30}\]{1,2}|\([^)\p{Nd}]{1,30}\)/gu;

export const TRANSCRIPT_LETTER = /\p{L}/u;
export const TRANSCRIPT_DIGIT = /\p{Nd}/u;
/** Splits a numbers-only answer into its tokens; the colon stays, it is part of a clock stamp. */
export const TRANSCRIPT_TOKEN_SEPARATOR = /[\s/,;|–—♪-]+/u;
/** `00:02` as a transcriber counts silence or music: zero-led minutes, two-digit seconds. */
export const TRANSCRIPT_CLOCK_STAMP = /^0\d:\d{2}$/u;
/** One stamp can be a time someone said; a run of them is a counter. */
// invariant(math): a run is two or more, by definition; one stamp alone is not a run
export const TRANSCRIPT_CLOCK_RUN_MIN = 2;

/**
 * A numbers-only transcript from audio whose PEAK is under this is not speech. The clip that produced
 * the invented "00:02 00:04" peaked at -45.5 dB; a voice reading numbers peaks far above -35 dB.
 */
// The seed of `file.stt.faintAudioPeakDb`.
export const TRANSCRIPT_FAINT_PEAK_DB = -35;

/** The stored text of an audio upload nobody spoke in; the model and the user read this. */
export const TRANSCRIPT_NO_SPEECH_FILE_LINE = 'No speech was detected in this audio file.';
