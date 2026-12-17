const CLOSING_ANGLE = '>';
const WHITESPACE = /\s/u;
const ASCII_UPPER = /[A-Z]/gu;
const DROPPED = ['script', 'style'] as const;

/** ASCII-only lower-casing: never changes the length, so positions in the copy are positions in the original. */
function asciiLower(value: string): string {
  return value.replaceAll(ASCII_UPPER, (char) => char.toLowerCase());
}

/** The end of a line-break tag (`<br>`, `<br />`, `</p>`, `</div>`, `</li>`) that starts at `at`, or -1. */
function breakTagEnd(lower: string, at: number): number {
  for (const closer of ['</p>', '</div>', '</li>']) {
    if (lower.startsWith(closer, at)) {
      return at + closer.length;
    }
  }
  if (!lower.startsWith('<br', at)) {
    return -1;
  }
  let index = at + 3;
  while (index < lower.length && WHITESPACE.test(lower.charAt(index))) {
    index += 1;
  }
  if (lower.charAt(index) === '/') {
    index += 1;
  }
  return lower.charAt(index) === CLOSING_ANGLE ? index + 1 : -1;
}

/** The dropped element (`script`, `style`) whose opener starts at `at` and which may still have a closer, or undefined. */
function droppedAt(lower: string, at: number, exhausted: ReadonlySet<string>): string | undefined {
  return DROPPED.find((name) => lower.startsWith(`<${name}`, at) && !exhausted.has(name));
}

/**
 * An HTML fragment with its tags removed, in ONE pass over the text, so a hostile run of `<` or of unclosed
 * `<script` openers costs time in proportion to its length, never its square (2026-12-18: a 400 KB run of `<` took
 * 2.8 s with the pattern-per-pass version). `<script>` and `<style>` are dropped with their content (an opener
 * with no closer is treated as an ordinary tag), `<br>`, `</p>`, `</div>` and `</li>` become a line break, any other
 * tag becomes a space, and a `<` with no `>` after it is plain text.
 */
export function stripFragmentTags(html: string): string {
  const lower = asciiLower(html);
  const closerFrom = new Map<string, number>();
  const exhausted = new Set<string>();
  const out: string[] = [];
  let copied = 0;
  let at = html.indexOf('<');
  while (at !== -1) {
    const dropped = droppedAt(lower, at, exhausted);
    let end = -1;
    let replacement = ' ';
    if (dropped !== undefined) {
      const found = lower.indexOf(`</${dropped}>`, Math.max(at, closerFrom.get(dropped) ?? 0));
      if (found === -1) {
        exhausted.add(dropped);
      } else {
        closerFrom.set(dropped, found);
        end = found + dropped.length + 3;
      }
    }
    if (end === -1) {
      end = breakTagEnd(lower, at);
      replacement = '\n';
    }
    if (end === -1) {
      const close = html.indexOf(CLOSING_ANGLE, at + 1);
      if (close === -1) {
        break;
      }
      end = close + 1;
      replacement = ' ';
    }
    out.push(html.slice(copied, at), replacement);
    copied = end;
    at = html.indexOf('<', end);
  }
  out.push(html.slice(copied));
  return out.join('');
}
