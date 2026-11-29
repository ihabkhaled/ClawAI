import {
  isRegexWhitespace,
  whitespaceRunEnd,
} from '../../../common/utilities/regex-whitespace.utility';

/*
 * Inline markers `toSpeakableText` removes, as single forward passes. Each
 * function returns exactly what the regular expression named in its comment
 * returned (`speakable-markdown-parity.spec.ts`). Three of them started with a
 * `\s*` or `[ \t]*`, which the backtracking engine re-scanned from every
 * position of a whitespace run that was not followed by the marker: a reply
 * with 200,000 spaces held the event loop for 16 to 20 s per step. Here a
 * whitespace run is read once and the marker after it is checked once.
 */

/** Footnote refs go with the space before them (`claim [^1]` becomes `claim`). Was `/\s*\[\^[^\]]+\]/g`. */
export function stripFootnoteRefs(text: string): string {
  let output = '';
  let copied = 0;
  let bracket = -1;
  let index = 0;
  while (index < text.length) {
    const isSpace = isRegexWhitespace(text.charCodeAt(index));
    if (!isSpace && text.charAt(index) !== '[') {
      index += 1;
      continue;
    }
    const marker = isSpace ? whitespaceRunEnd(text, index) : index;
    if (text.startsWith('[^', marker)) {
      if (bracket < marker + 2) {
        bracket = text.indexOf(']', marker + 2);
      }
      // No `]` left: nothing after this point can be a footnote ref either.
      if (bracket === -1) {
        break;
      }
      // `[^\]]+` needs at least one character between `[^` and `]`.
      if (bracket > marker + 2) {
        output += text.slice(copied, index);
        copied = bracket + 1;
        index = copied;
        continue;
      }
    }
    // Every start inside the run reaches the same marker, so all of them fail.
    index = marker + 1;
  }
  return output + text.slice(copied);
}

/** Citation markers go with the space before them (`true [12]` becomes `true`). Was `/\s*\[\d{1,3}\]/g`. */
export function stripCitationMarkers(text: string): string {
  let output = '';
  let copied = 0;
  let index = 0;
  while (index < text.length) {
    const isSpace = isRegexWhitespace(text.charCodeAt(index));
    if (!isSpace && text.charAt(index) !== '[') {
      index += 1;
      continue;
    }
    const marker = isSpace ? whitespaceRunEnd(text, index) : index;
    const end = citationEnd(text, marker);
    if (end !== -1) {
      output += text.slice(copied, index);
      copied = end;
      index = end;
      continue;
    }
    index = marker + 1;
  }
  return output + text.slice(copied);
}

/**
 * An HTML tag becomes one space (`a<br/>b` becomes `a b`): a `<`, an optional
 * `/`, an ASCII letter (either case), then everything up to the next `>`. This
 * is the match set of the case-insensitive tag pattern it replaces; the spec
 * pins it with fixed cases because that pattern must not appear in code.
 */
export function replaceHtmlTags(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  let close = -1;
  for (;;) {
    const start = text.indexOf('<', from);
    if (start === -1) {
      break;
    }
    const letter =
      text.charAt(start + 1) === '/' && isAsciiLetter(text.charCodeAt(start + 2))
        ? start + 2
        : start + 1;
    if (!isAsciiLetter(text.charCodeAt(letter))) {
      from = start + 1;
      continue;
    }
    if (close < letter + 1) {
      close = text.indexOf('>', letter + 1);
    }
    // No `>` left: no later `<` can close either.
    if (close === -1) {
      break;
    }
    output += `${text.slice(copied, start)} `;
    copied = close + 1;
    from = copied;
  }
  return output + text.slice(copied);
}

// A table pipe and the blanks around it become `, `. Was /[ \t]*\|[ \t]*/g with ', '.
export function pipesToCommas(text: string): string {
  let output = '';
  let copied = 0;
  let index = 0;
  while (index < text.length) {
    const pipe = blankRunEnd(text, index);
    if (text.charAt(pipe) !== '|') {
      // Every start inside the blank run reaches the same non-pipe character.
      index = pipe + 1;
      continue;
    }
    output += `${text.slice(copied, index)}, `;
    copied = blankRunEnd(text, pipe + 1);
    index = copied;
  }
  return output + text.slice(copied);
}

/** The first index at or after `from` that is not a space or a tab, or the text's length. */
export function blankRunEnd(text: string, from: number): number {
  let index = from;
  while (index < text.length && isBlank(text.charAt(index))) {
    index += 1;
  }
  return index;
}

/** `[ \t]`. */
export function isBlank(character: string): boolean {
  return character === ' ' || character === '\t';
}

/** `[0-9]` (what `\d` matches). */
export function isAsciiDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

/** `[A-Za-z]`: what `[a-z]` matches with the `i` flag and without `u`. */
function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

/** The index just past `[N]`, `[NN]` or `[NNN]` at `at`, or -1 (`\[\d{1,3}\]`). */
function citationEnd(text: string, at: number): number {
  if (text.charAt(at) !== '[') {
    return -1;
  }
  let digits = 0;
  while (digits < 3 && isAsciiDigit(text.charCodeAt(at + 1 + digits))) {
    digits += 1;
  }
  return digits > 0 && text.charAt(at + 1 + digits) === ']' ? at + 2 + digits : -1;
}
