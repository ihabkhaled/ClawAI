// invariant(protocol): OpenRouter's `supported_efforts: null` means it takes all of these.
export const OPENROUTER_ALL_EFFORTS: readonly string[] = ['low', 'medium', 'high'];

/** Turns reasoning off; every OpenRouter model takes it except one marked `reasoning.mandatory`. */
// invariant(protocol): OpenRouter's documented value.
export const OPENROUTER_EFFORT_OFF = 'none';
