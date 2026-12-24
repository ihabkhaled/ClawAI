import { PRIVATE_NAME_NEIGHBOUR } from '../constants/private-work.constants';
import { PLATFORM_NAME_QUALIFIERS } from '../constants/platform-need.constants';

/** A connected app's name or slug standing as a word of its own ("make" is not in "makes"). */
export function hasName(text: string, name: string): boolean {
  let from = text.indexOf(name);
  while (from >= 0) {
    const before = text[from - 1] ?? '';
    const after = text[from + name.length] ?? '';
    if (!PRIVATE_NAME_NEIGHBOUR.test(before) && !PRIVATE_NAME_NEIGHBOUR.test(after)) return true;
    from = text.indexOf(name, from + 1);
  }
  return false;
}

/**
 * The words a name like "Atlassian (Jira, Confluence, Bitbucket)" stands for: the part before the bracket and each
 * one inside it. A bracket that only says which edition ("(live)", "(remote)") names no product.
 */
function productWords(name: string): string[] {
  const open = name.indexOf('(');
  const close = name.lastIndexOf(')');
  return open < 0 || close < open
    ? []
    : [name.slice(0, open), ...name.slice(open + 1, close).split(',')]
        .map((part) => part.trim().toLocaleLowerCase())
        .filter((part) => part.length >= 3 && !PLATFORM_NAME_QUALIFIERS.has(part));
}

/** Whether lower-cased text names one of the app's products as a whole word. */
export function namesProduct(lower: string, name: string): boolean {
  return productWords(name).some((word) => hasName(lower, word));
}
