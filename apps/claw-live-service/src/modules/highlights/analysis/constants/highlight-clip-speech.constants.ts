// A chosen clip heard again for its captions (2026-12-13). The clip's range of the SOURCE is cut in
// pieces of at most 12 s at measured pauses, exactly like a TRANSCRIBE chunk; the admin's `speechClip`
// chain decides which model hears them (the API role builds that, never the worker).

/** Names the kind of a speech request id: `hl:<job>:clip:<clip>:<piece>`. */
// invariant(wire): the marker the worker's client and the gateway read in a request id; not a setting.
export const HIGHLIGHT_CLIP_SPEECH_ID_KIND = 'clip';
export const HIGHLIGHT_CLIP_SPEECH_AUDIO_PREFIX = 'clip-speech-';
/**
 * The largest WAV a whole clip is cut to before it is split into pieces: 180 s (the longest clip) of
 * 16 kHz mono 16-bit samples is 5.76 MB. Each piece sent is far smaller (at most 12 s).
 */
// invariant(wire): sized from the longest clip (180 s) and the fixed audio format of the cutter.
export const HIGHLIGHT_CLIP_SPEECH_MAX_WAV_BYTES = 6 * 1024 * 1024;
