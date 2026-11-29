/** A model's size guessed from its Hugging Face tags: `7.6B` and its rounded billions. */
export interface HfParameterCountGuess {
  label: string;
  billions: number;
}

/** The first `<digits>[.<digits>] B` size found in one tag, as written. */
export interface HfSizeToken {
  whole: string;
  fraction: string;
}
