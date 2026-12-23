/** One short question a file step asks a model on the user's behalf. */
export type FileHelperQuestion<T> = {
  prompt: string;
  /** Names the step on the usage record. */
  workflow: string;
  /** Tells apart two questions of the same step in one turn, so each is counted. */
  part: string;
  maxOutputTokens: number;
  /** The answer read, or null when it is not one. */
  parse: (raw: string) => T | null;
};
