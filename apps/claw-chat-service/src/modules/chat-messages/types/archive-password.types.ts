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

/** What one password label of a message gave, and where the label stands. */
export type LocatedPassword = PasswordValues & { index: number; end: number };

/** Where a password label stands, which decides whether a plain word after it is a value. */
export type LabelPlace = {
  giving: boolean;
  answersQuestion: boolean;
  mayEndMessage: boolean;
  /** A file is talked about, so a short number or a plain word can be its password. */
  besideFile: boolean;
  /** The message asks to lock or open something. */
  locking: boolean;
};
