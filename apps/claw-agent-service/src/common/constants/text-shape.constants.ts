/**
 * Values for the linear secret shape check in `jwt-shape.utility.ts`. It mirrors
 * a part of the regular expression the check replaced; the character classes
 * themselves are in `ascii-class.utility.ts`.
 */

/** What a JWT starts with: base64url of `{"`. */
export const JWT_HEADER_PREFIX = 'eyJ';
