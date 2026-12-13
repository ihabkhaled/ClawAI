/**
 * Nest injection token of the clip re-hear port (`HighlightClipSpeechPort`). Optional: RENDER reads
 * the stored transcript when nothing is provided under it. The module that provides the port
 * (gateway or models) provides AND exports this token and is @Global, like the tokens in
 * `contracts/constants/highlight-tokens.constants.ts`.
 */
export const HIGHLIGHT_CLIP_SPEECH_PORT = Symbol('HIGHLIGHT_CLIP_SPEECH_PORT');
