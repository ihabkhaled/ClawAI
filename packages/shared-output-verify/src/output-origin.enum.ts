/**
 * Where the bytes came from. Substance checks (refusal, echo, placeholder, wrapper) only judge what
 * a model wrote; fidelity checks only judge a conversion of existing bytes.
 */
export enum OutputOrigin {
  WRITER = 'writer',
  CONVERT = 'convert',
  DOWNLOAD = 'download',
}
