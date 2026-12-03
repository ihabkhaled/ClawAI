/**
 * Private key armor: PEM (plain, RSA, EC, DSA, encrypted), OpenSSH and PGP (`… KEY BLOCK`).
 * Every pattern is linear: the label before `PRIVATE KEY` is bounded, and the others are sticky
 * (they only match where the scan stands).
 */
export const PRIVATE_KEY_HEADER_PATTERN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/iu;

export const PRIVATE_KEY_BEGIN_PATTERN = /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/giu;

export const PRIVATE_KEY_END_PATTERN = /-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/giu;

/**
 * A run only key material has (armor lines carry 64 to 76 base64 characters). Without one,
 * two armor lines are prose that names them, and the text between is left alone.
 */
export const PRIVATE_KEY_MATERIAL_RUN_PATTERN = /[A-Za-z0-9+/]{32}/u;

/** Blanks, line breaks, e-mail quote marks and the escaped `\n` of a one-line copy. */
export const PRIVATE_KEY_GAP_PATTERN = /(?:[\s>]|\\[rn])*/y;

/** The header lines an encrypted or PGP block carries before its material. */
export const PRIVATE_KEY_ARMOR_HEADER_PATTERN =
  /(?:Proc-Type|DEK-Info|Version|Comment|Charset|MessageID|Hash):[^\r\n\\]{0,200}/y;

/** One whole base64 word: it must end at a blank, a quote or punctuation. */
export const PRIVATE_KEY_TOKEN_PATTERN = /[A-Za-z0-9+/=]+(?![^\s\\"'`.,;)\]}<>])/y;

/** A word this long after a BEGIN line is key material, never a word of prose that matters. */
export const PRIVATE_KEY_MIN_TOKEN_CHARS = 16;

/** The short last line of a block: it counts only after material, and only if it mixes these. */
export const PRIVATE_KEY_LETTER_PATTERN = /[A-Za-z]/u;
export const PRIVATE_KEY_NON_LETTER_PATTERN = /[0-9+/=]/u;
