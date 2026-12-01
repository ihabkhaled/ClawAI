/** Why a saved model chain is refused. Each admin policy maps it to its own stable error code. */
export enum PlatformModelChoiceProblem {
  STYLE_MISMATCH = 'STYLE_MISMATCH',
  UNKNOWN_MODEL = 'UNKNOWN_MODEL',
  NOT_VISION = 'NOT_VISION',
  CATALOG_UNAVAILABLE = 'CATALOG_UNAVAILABLE',
}
