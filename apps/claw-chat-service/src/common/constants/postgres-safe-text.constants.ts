// Postgres rejects a NUL byte in a text column with SQLSTATE 22021,
// "invalid byte sequence for encoding UTF8: 0x00". Built from a char code so
// no control byte is ever embedded in this source file.
export const NUL_BYTE = String.fromCharCode(0);

// With the u flag a regex walks code points, so this matches only an UNPAIRED
// surrogate; a complete emoji is one code point and is left alone.
export const LONE_SURROGATE_PATTERN = /[\uD800-\uDFFF]/gu;

export const REPLACEMENT_CHARACTER = '\uFFFD';
