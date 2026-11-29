// The parts of an arXiv Atom entry read by `official-api-format.utility.ts`, as openers and
// closers for the forward-only scans in `html-scan.utility.ts`. A closer finds where the end tag
// starts, so `</title >` (valid XML) ends the element too.
export const ARXIV_ENTRY_OPENER_RE = /<(entry)\b/gu;
export const ARXIV_AUTHOR_NAME_OPENER_RE = /<(name)\b/gu;
export const ARXIV_FIELD_OPENER_RE = /<(title|summary|published)\b/gu;
export const ARXIV_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['entry', /<\/entry(?=[\t\n\f\r />])/gu],
  ['name', /<\/name(?=[\t\n\f\r />])/gu],
  ['title', /<\/title(?=[\t\n\f\r />])/gu],
  ['summary', /<\/summary(?=[\t\n\f\r />])/gu],
  ['published', /<\/published(?=[\t\n\f\r />])/gu],
]);
