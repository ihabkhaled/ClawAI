/**
 * An audio token price more than this many times the text input price is not a per-token price
 * (OpenRouter listed one model at $100 per million audio tokens against $0.10 text on
 * 2026-11-30), so it is left out. The widest real step seen that day was 12.8 (gpt-audio).
 */
export const MAX_AUDIO_PRICE_TO_INPUT_RATIO = 50;
