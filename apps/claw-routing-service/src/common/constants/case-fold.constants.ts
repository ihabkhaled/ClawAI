/**
 * Two code points that are the same letter under the `iu` flags. A case-insensitive
 * backreference compares with the same simple case folding a `iu` literal matches
 * with, so `ſ` equals `s` and the Kelvin sign equals `k`, exactly as before.
 * Anchored, one code point each side: constant time.
 */
export const SAME_CODE_POINT_IGNORING_CASE = /^([\s\S])\1$/iu;

/** Code points below this are ASCII, where simple case folding is plain lower-casing. */
export const ASCII_CODE_POINT_LIMIT = 0x80;
