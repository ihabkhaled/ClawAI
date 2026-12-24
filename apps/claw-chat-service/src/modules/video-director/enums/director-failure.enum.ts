export enum DirectorFailure {
  /** The model said the request is unsafe or not a video request. */
  REFUSED = 'REFUSED',
  /** The answer was not a valid storyboard, also after the one repair try. */
  INVALID = 'INVALID',
  /** The model call itself failed. */
  UNAVAILABLE = 'UNAVAILABLE',
}
