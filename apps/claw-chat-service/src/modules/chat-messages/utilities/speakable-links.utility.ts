import { isRegexWhitespace } from '../../../common/utilities/regex-whitespace.utility';

/*
 * The link steps of `toSpeakableText`, as single forward passes. Each function
 * returns exactly what the regular expression named in its comment returned
 * (`speakable-markdown-parity.spec.ts` runs both on generated inputs). The
 * regexes searched from every opener to the end of the reply when no closer
 * followed, so `![![![…`, `[[[…` or `<http://<http://…` cost seconds; here a
 * cached "next closer" index only ever moves forward.
 */

/** `![alt](url)` becomes `alt`. Was `/!\[([^\]]*)\]\([^)]*\)/g` with `'$1'`. */
export function stripImageLinks(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  let bracket = -1;
  let paren = -1;
  for (;;) {
    const start = text.indexOf('![', from);
    if (start === -1) {
      break;
    }
    if (bracket < start + 2) {
      bracket = text.indexOf(']', start + 2);
    }
    if (bracket === -1) {
      break;
    }
    if (text.charAt(bracket + 1) !== '(') {
      from = start + 1;
      continue;
    }
    if (paren < bracket + 2) {
      paren = text.indexOf(')', bracket + 2);
    }
    if (paren === -1) {
      break;
    }
    output += text.slice(copied, start) + text.slice(start + 2, bracket);
    copied = paren + 1;
    from = copied;
  }
  return output + text.slice(copied);
}

/** `[text](url)` becomes `text`. Was `/\[([^\]]+)\]\([^)]*\)/g` with `'$1'`. */
export function stripLinks(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  let bracket = -1;
  let paren = -1;
  for (;;) {
    const start = text.indexOf('[', from);
    if (start === -1) {
      break;
    }
    if (bracket < start + 1) {
      bracket = text.indexOf(']', start + 1);
    }
    if (bracket === -1) {
      break;
    }
    // `[^\]]+` needs one character, and the link target must follow at once.
    if (bracket === start + 1 || text.charAt(bracket + 1) !== '(') {
      from = start + 1;
      continue;
    }
    if (paren < bracket + 2) {
      paren = text.indexOf(')', bracket + 2);
    }
    if (paren === -1) {
      break;
    }
    output += text.slice(copied, start) + text.slice(start + 1, bracket);
    copied = paren + 1;
    from = copied;
  }
  return output + text.slice(copied);
}

/** `<https://host/path>` loses its brackets. Was `/<(https?:\/\/[^>\s]+)>/g` with `'$1'`. */
export function unwrapAutolinks(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  // The first `>` or whitespace at or after the last body start looked at.
  let stop = -1;
  for (;;) {
    const start = text.indexOf('<http', from);
    if (start === -1) {
      break;
    }
    const body = schemeEnd(text, start + 1);
    if (body === -1) {
      from = start + 1;
      continue;
    }
    if (stop < body) {
      stop = autolinkStop(text, body);
    }
    if (stop === text.length) {
      break;
    }
    if (stop === body || text.charAt(stop) !== '>') {
      from = start + 1;
      continue;
    }
    output += text.slice(copied, start) + text.slice(start + 1, stop);
    copied = stop + 1;
    from = copied;
  }
  return output + text.slice(copied);
}

/**
 * A bare URL becomes its host plus the sentence punctuation that ended it
 * (`https://docs.example.com/a/b.` becomes `docs.example.com.`). Was
 * `/https?:\/\/([^\s/?#)\]>]+)[^\s)\]>]*?([.,;:!?]*)(?=\s|$|[)\]>])/g` with
 * `'$1$2'`: the host is the longest run of host characters, the match ends at
 * the first whitespace, `)`, `]`, `>` or the end, and `$2` is the punctuation
 * run that ends it (never reaching back into the host). The lazy middle and the
 * greedy punctuation retried every split of a punctuation run that did not end
 * the URL, which took ~65 s for `http://a/` and 200,000 question marks.
 */
export function shortenBareUrls(text: string): string {
  let output = '';
  let copied = 0;
  let from = 0;
  for (;;) {
    const start = text.indexOf('http', from);
    if (start === -1) {
      break;
    }
    const host = schemeEnd(text, start);
    const hostEnd = host === -1 ? -1 : runEnd(text, host, isUrlHostCharacter);
    if (hostEnd === -1 || hostEnd === host) {
      from = start + 1;
      continue;
    }
    const end = runEnd(text, hostEnd, isUrlCharacter);
    let punctuation = end;
    while (punctuation > hostEnd && isUrlEndPunctuation(text.charCodeAt(punctuation - 1))) {
      punctuation -= 1;
    }
    output += text.slice(copied, start) + text.slice(host, hostEnd) + text.slice(punctuation, end);
    copied = end;
    from = end;
  }
  return output + text.slice(copied);
}

/** The index just past `http://` or `https://` at `at`, or -1 (`https?:\/\/`). */
function schemeEnd(text: string, at: number): number {
  if (!text.startsWith('http', at)) {
    return -1;
  }
  const afterHttp = at + 4;
  if (text.charAt(afterHttp) === 's') {
    return text.startsWith('://', afterHttp + 1) ? afterHttp + 4 : -1;
  }
  return text.startsWith('://', afterHttp) ? afterHttp + 3 : -1;
}

/** The first `>` or whitespace at or after `from`, or the text's length (`[^>\s]+` ends there). */
function autolinkStop(text: string, from: number): number {
  let index = from;
  while (
    index < text.length &&
    text.charAt(index) !== '>' &&
    !isRegexWhitespace(text.charCodeAt(index))
  ) {
    index += 1;
  }
  return index;
}

/** The first index at or after `from` whose character `accepts` refuses, or the text's length. */
function runEnd(text: string, from: number, accepts: (code: number) => boolean): number {
  let index = from;
  while (index < text.length && accepts(text.charCodeAt(index))) {
    index += 1;
  }
  return index;
}

/** `[^\s)\]>]`: a character that can be part of a bare URL. */
function isUrlCharacter(code: number): boolean {
  return !isRegexWhitespace(code) && code !== 0x29 && code !== 0x5d && code !== 0x3e;
}

/** `[^\s/?#)\]>]`: a URL character that can be part of its host. */
function isUrlHostCharacter(code: number): boolean {
  return isUrlCharacter(code) && code !== 0x2f && code !== 0x3f && code !== 0x23;
}

/** `[.,;:!?]`: sentence punctuation a URL may end with. */
function isUrlEndPunctuation(code: number): boolean {
  return (
    code === 0x2e ||
    code === 0x2c ||
    code === 0x3b ||
    code === 0x3a ||
    code === 0x21 ||
    code === 0x3f
  );
}
