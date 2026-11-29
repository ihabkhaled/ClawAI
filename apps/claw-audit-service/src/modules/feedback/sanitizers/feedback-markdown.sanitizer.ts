import {
  FEEDBACK_ALLOWED_LINK_PROTOCOLS,
  FEEDBACK_MAX_CONTENT_LENGTH,
} from '@claw/shared-constants';

import {
  FEEDBACK_DANGEROUS_URL_SCHEMES,
  FEEDBACK_HTML_ENTITY_REPLACEMENTS,
  FEEDBACK_MAX_CODE_POINT,
  FEEDBACK_MAX_DECODE_PASSES,
  FEEDBACK_REPLACEMENT_CHARACTER,
} from '../constants/feedback-sanitizer.constants';
import { replaceAngleTags } from '../utilities/angle-tag.utility';
import { stripBlockquoteMarkers } from '../utilities/blockquote-marker.utility';
import { unwrapMarkdownLinks } from '../utilities/markdown-link-unwrap.utility';

// THE authoritative sanitizer. Anything the client does is convenience only —
// feedback content is hostile input and is cleaned here before it is stored.
//
// Feedback is stored and rendered as Markdown through react-markdown WITHOUT
// rehype-raw, so raw HTML is already inert on render. Stripping it here as well
// means a ticket can never carry markup to any other consumer either.

// Removes every C0/C1 control character except newline and tab, by code point,
// so no control byte is ever embedded in this source file. A NUL reaching
// Postgres is an unhandled 500, not a validation error.
function stripControlCharacters(value: string): string {
  let output = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    const isAllowedWhitespace = character === '\n' || character === '\t';
    const isControl = code < 32 || (code >= 127 && code <= 159);
    if (isAllowedWhitespace || !isControl) {
      output += character;
    }
  }
  return output;
}

// A numeric entity's character; past U+10FFFF it is U+FFFD, never a RangeError.
function codePointText(codePoint: number): string {
  return codePoint > FEEDBACK_MAX_CODE_POINT
    ? FEEDBACK_REPLACEMENT_CHARACTER
    : String.fromCodePoint(codePoint);
}

// Decodes percent- and entity-encoded forms repeatedly so an obfuscated
// `java&#115;cript:` or `java%73cript:` is judged on what it actually resolves
// to. Used for the DECISION only — the stored text keeps the author's spelling.
function fullyDecode(target: string): string {
  let current = target.trim();
  let previous = '';
  let passes = 0;

  while (passes < FEEDBACK_MAX_DECODE_PASSES && current !== previous) {
    previous = current;
    try {
      current = decodeURIComponent(current);
    } catch {
      // A malformed percent-escape simply ends the decode loop.
    }
    current = current.replaceAll(/&#x([0-9A-Fa-f]+);?/gi, (_match: string, hex: string) =>
      codePointText(Number.parseInt(hex, 16)),
    );
    current = current.replaceAll(/&#(\d+);?/g, (_match: string, decimal: string) =>
      codePointText(Number.parseInt(decimal, 10)),
    );
    current = current.replaceAll(
      /&([a-zA-Z0-9]+);?/g,
      (entityMatch: string, entityName: string) =>
        FEEDBACK_HTML_ENTITY_REPLACEMENTS[entityName.toLowerCase()] ?? entityMatch,
    );
    passes += 1;
  }

  return current;
}

function isSafeLinkTarget(target: string): boolean {
  const decoded = fullyDecode(target);
  const collapsed = stripControlCharacters(decoded).replaceAll(/\s/g, '').toLowerCase();

  if (FEEDBACK_DANGEROUS_URL_SCHEMES.some((scheme) => collapsed.startsWith(scheme))) {
    return false;
  }

  try {
    const url = new URL(decoded);
    return (FEEDBACK_ALLOWED_LINK_PROTOCOLS as readonly string[]).includes(url.protocol);
  } catch {
    // Not absolute. A relative path is fine; anything carrying a scheme-like
    // prefix before the first slash is not.
    const colon = collapsed.indexOf(':');
    const slash = collapsed.indexOf('/');
    return colon === -1 || (slash !== -1 && slash < colon);
  }
}

// Single pass over the input, so no replacement can ever be re-examined and no
// output character can combine with another to form markup.
//
// Only `&` and `<` are escaped. An HTML element cannot begin without `<`, so
// escaping it is already sufficient to make the output tag-free; `>` on its own
// is inert, and escaping it would break Markdown blockquotes, which start with
// a literal `>`. Safety here comes from `<` being impossible, not from
// mangling every punctuation mark.
function escapeMarkupCharacters(value: string): string {
  let output = '';
  for (const character of value) {
    if (character === '&') output += '&amp;';
    else if (character === '<') output += '&lt;';
    else output += character;
  }
  return output;
}

// Index of the `)` that closes a link target starting at `from`, or -1. The target may hold one
// level of nested parentheses; it ends at the first top-level `)` and fails at an unclosed `(`.
function linkTargetEnd(value: string, from: number): number {
  let index = from;
  while (index < value.length) {
    const character = value.charAt(index);
    if (character === ')') return index;
    if (character === '(') {
      let inner = index + 1;
      while (inner < value.length && value.charAt(inner) !== '(' && value.charAt(inner) !== ')') {
        inner += 1;
      }
      if (value.charAt(inner) !== ')') return -1;
      index = inner;
    }
    index += 1;
  }
  return -1;
}

// Collapses every `[text](target)` / `![text](target)` whose target is not provably safe to its
// text. CodeQL js/polynomial-redos: the earlier single regex re-scanned to the first `]` from
// every `[`, so a body of `[` cost the square of its length. This scan finds the same matches
// (leftmost first, same text and target) with each `]` and each target looked up once.
function collapseUnsafeLinks(value: string): string {
  const targetEnds = new Map<number, number>();
  let output = '';
  let copied = 0;
  let open = value.indexOf('[');
  let close = -1;
  while (open >= 0) {
    if (close < open) close = value.indexOf(']', open + 1);
    if (close < 0) break;
    let end = targetEnds.get(close);
    if (end === undefined) {
      end = value.charAt(close + 1) === '(' ? linkTargetEnd(value, close + 2) : -1;
      targetEnds.set(close, end);
    }
    if (end < 0) {
      open = value.indexOf('[', open + 1);
      continue;
    }
    const start = open - 1 >= copied && value.charAt(open - 1) === '!' ? open - 1 : open;
    const target = value.slice(close + 2, end);
    output += value.slice(copied, start);
    output += isSafeLinkTarget(target) ? value.slice(start, end + 1) : value.slice(open + 1, close);
    copied = end + 1;
    open = value.indexOf('[', copied);
  }
  return output + value.slice(copied);
}

export function sanitizeFeedbackMarkdown(input: string): string {
  if (input.length === 0) {
    return '';
  }

  let result = stripControlCharacters(input.normalize('NFC'));

  // Any Markdown link or image whose target is not provably safe collapses to
  // its visible text, so the payload is gone but the author's words survive.
  // Done BEFORE escaping, so the decision is made on the author's real target.
  //
  // The target pattern allows one level of nested parentheses. `[^)]+` stopped
  // at the first `)`, so `[x](javascript:alert(1))` left a stray `)` behind in
  // the output — and a URL that legitimately contains brackets was mangled.
  result = collapseUnsafeLinks(result);

  // Neutralise the markup metacharacters instead of trying to remove tags.
  //
  // Removal by pattern is "incomplete multi-character sanitization": stripping
  // one match can splice the remaining text into a NEW match, so proving it
  // safe means case-analysing every nesting. `<scr<!-- -->ipt>` reassembles
  // into `<script>` the moment the comment is removed. Escaping has no such
  // failure mode — after this pass the output provably contains no `<`, so it
  // provably contains no tag, whatever the input was.
  //
  // `&` goes first, otherwise the entities produced below would themselves be
  // re-encoded and a literal `&lt;` typed by the author would become ambiguous.
  result = escapeMarkupCharacters(result);

  return result.slice(0, FEEDBACK_MAX_CONTENT_LENGTH);
}

// Feedback is anonymous input (up to 20,000 characters). The image, link,
// blockquote and tag steps used patterns that rescanned the rest of the text
// from every unclosed opener or blank line start (20,000 blank lines: 165 ms);
// they are forward scans with the same results now. The remaining patterns are
// linear: a start that fails can only be the last opener of its kind on a line.
export function toSearchText(markdown: string): string {
  const withoutEmphasis = markdown
    .replaceAll(/```[\s\S]*?```/g, ' ')
    .replaceAll(/^#{1,6}\s+/gm, '')
    .replaceAll(/(\*\*|__)(.*?)\1/g, '$2')
    .replaceAll(/(\*|_)(.*?)\1/g, '$2');
  const withoutLinks = unwrapMarkdownLinks(
    unwrapMarkdownLinks(withoutEmphasis, '!['),
    '[',
  ).replaceAll(/`([^`]+)`/g, '$1');
  return replaceAngleTags(stripBlockquoteMarkers(withoutLinks), ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Title and subject are plain text, never Markdown, but they are still author
// input that reaches an admin's screen and any downstream consumer. They get
// the same control-character strip and the same markup escape, so the whole
// stored ticket is inert — not just the body. React escapes on render, but the
// server is the authority here, and a ticket is read by more than one client.
export function sanitizeFeedbackPlainText(input: string, maxLength: number): string {
  return input.length === 0
    ? ''
    : escapeMarkupCharacters(stripControlCharacters(input.normalize('NFC'))).slice(0, maxLength);
}
