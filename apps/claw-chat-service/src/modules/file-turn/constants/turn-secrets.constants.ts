import { FileFormat } from '@claw/shared-types';

/** The names routing and the writers know the passwords of a message under: `SECRET_1`. */
export const EVERY_SECRET_REF = /SECRET_\d+/gu;
// invariant(security): fewer words than this around a password are "it is ..." and not a request.
export const REQUEST_MIN_WORDS = 3;
/** What a new password can be set on. */
export const LOCKABLE_FORMATS: ReadonlySet<string> = new Set([
  FileFormat.PDF,
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
]);
