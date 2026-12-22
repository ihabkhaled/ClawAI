/**
 * What one reading of a message found (ADR-312). `clear` may protect a new archive. `hidden` holds
 * `clear` and the values too unsure to set: they are tried against the source and kept from models.
 */
export type PasswordValues = {
  clear: string[];
  hidden: string[];
};

/** A whole message. `kept` is hidden on every later turn too, not only where it was written. */
export type PasswordReading = PasswordValues & {
  kept: string[];
};

/** Where a password label stands, which decides whether a plain word after it is a value. */
export type LabelPlace = {
  giving: boolean;
  answersQuestion: boolean;
  mayEndMessage: boolean;
};
