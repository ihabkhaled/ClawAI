// invariant(provider-limit): a filmed shot is 3 to 15 whole seconds on every filming vendor.
export const FILM_SHOT_MIN_SECONDS = 3;
// invariant(provider-limit): the longest filmed shot every vendor in the plan takes
export const FILM_SHOT_MAX_SECONDS = 15;
// invariant(wire): ids are keys only and never reach a path or a command.
export const ID_PATTERN = /^[a-z][a-z0-9-]{0,23}$/u;
// invariant(wire): a language tag is a 2 to 3 letter language and at most three subtags of 2 to 8 letters or digits.
export const LANGUAGE_PRIMARY_PATTERN = /^[a-z]{2,3}$/u;
export const LANGUAGE_SUBTAG_PATTERN = /^[A-Za-z0-9]{2,8}$/u;
// invariant(wire): a language tag has at most three subtags here (language, script, region)
export const LANGUAGE_MAX_SUBTAGS = 3;
export const LANGUAGE_TAG_MESSAGE =
  'Invalid string: must match pattern /^[a-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/u';
// invariant(safety): hidden and direction characters never go into a prompt or a file: these code point ranges
// (control characters except tab and line feed, zero-width and direction marks, the byte order mark).
export const HIDDEN_CODE_POINT_RANGES: readonly (readonly [number, number])[] = [
  [0x00, 0x08],
  [0x0b, 0x1f],
  [0x7f, 0x9f],
  [0x200b, 0x200c],
  [0x202a, 0x202e],
  [0x2060, 0x2060],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];
// invariant(safety): links, paths and code never go into a prompt or a file.
export const FORBIDDEN =
  /(?:[a-z][a-z0-9+.-]{1,15}:\/\/|\bwww\.|\b[a-z]:[\\/]|\.\.[\\/]|<\s*[a-z!/?]|\$\(|`|\bdata:[a-z]+\/)/iu;
