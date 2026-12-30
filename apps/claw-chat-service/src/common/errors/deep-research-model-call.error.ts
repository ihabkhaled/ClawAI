/** A model call of the report writer that gave no usable text. `stopped` is the user's Stop. */
export class DeepResearchModelCallError extends Error {
  constructor(
    message: string,
    readonly stopped: boolean,
  ) {
    super(message);
  }
}
