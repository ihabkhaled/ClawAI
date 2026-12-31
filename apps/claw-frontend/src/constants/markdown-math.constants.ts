/**
 * One pass over an answer, in priority order: code and URLs (kept), bracket
 * maths, other escapes (kept), dollar maths, then a lone dollar. A single-dollar
 * pair is maths only when it hugs its content and no digit follows it, so
 * "$5 and $10" stays money.
 */
export const MATH_TOKEN_PATTERN =
  /^[ \t]*(?<fence>```|~~~)[\s\S]*?(?:^[ \t]*\k<fence>|(?![\s\S]))|(?<tick>`+)[\s\S]*?\k<tick>|https?:\/\/[^\s)>\]]+|\\\((?<inline>[^\n]+?)\\\)|\\\[(?<display>[\s\S]+?)\\\]|\\[\s\S]|(?<maths>\$\$[\s\S]+?\$\$|\$(?![\s$])(?:\\.|[^$\\\n])*?(?<![\s\\])\$(?!\d))|(?<lone>\$)/gm;

/** A backslash command, power, index or equals sign: what tells bracket maths from an escaped bracket. */
export const MATH_SIGN_PATTERN = /[\\^_=]/;

export const MATH_DISPLAY_FENCE = '$$';

/** Caps on what one formula may expand to, so model output cannot freeze the page. */
export const MATH_RENDER_OPTIONS = {
  // invariant(security): caps macro expansion so hostile maths cannot hang the page
  maxExpand: 200,
  // invariant(security): caps drawn size so hostile maths cannot cover the page
  maxSize: 20,
  strict: 'ignore',
  trust: false,
} as const;

// invariant(security): caps maths drawn per message on public pages, which anyone can request
export const PUBLIC_MATH_MAX_DOLLARS = 400;

/** Classes of the drawn formula, which the text-direction pass must not read as prose. */
export const MATH_RENDERED_CLASSES: ReadonlySet<string> = new Set(['katex', 'katex-display']);
