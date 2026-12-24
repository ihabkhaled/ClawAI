/** The `check` param of VERIFY_FAILED. Not a second error list: the code stays FileErrorCode. */
export enum VerifyCheck {
  EMPTY = 'empty',
  TYPE_MISMATCH = 'type_mismatch',
  CORRUPT = 'corrupt',
  PROTECTED = 'protected',
  UNSAFE_PATH = 'unsafe_path',
  WRAPPER = 'wrapper',
  REFUSED = 'refused',
  REASONING = 'reasoning',
  PLACEHOLDER = 'placeholder',
  ECHO = 'echo',
  TRUNCATED = 'truncated',
  INCOMPLETE = 'incomplete',
  FIDELITY = 'fidelity',
}
