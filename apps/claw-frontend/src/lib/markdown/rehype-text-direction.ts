import { MATH_RENDERED_CLASSES } from '@/constants/markdown-math.constants';
import {
  BIDI_BLOCK_TAGS,
  BIDI_CODE_TAGS,
  BIDI_ISOLATE_TAGS,
  BIDI_LIST_TAGS,
  BIDI_UNWRAPPABLE_TAGS,
} from '@/constants/text-direction.constants';
import { TextDirection } from '@/enums/text-direction.enum';
import type { BidiHastNode } from '@/types/text-direction.types';
import { hasRtlLetter, resolveTextDirection } from '@/utilities/text-direction.utility';

/** A drawn formula: its letters say nothing about the sentence's direction. */
function isFormula(node: BidiHastNode): boolean {
  const classes = node.properties?.['className'];
  return Array.isArray(classes) && classes.some((name) => MATH_RENDERED_CLASSES.has(String(name)));
}

/** A node's own prose: code is left out, and a list item skips nested lists. */
function proseOf(node: BidiHastNode, skipLists: boolean): string {
  if (node.type === 'text') {
    return node.value ?? '';
  }
  const tag = node.tagName ?? '';
  if (BIDI_CODE_TAGS.has(tag) || isFormula(node)) {
    return ' ';
  }
  const text = (node.children ?? [])
    .filter((child) => !(skipLists && BIDI_LIST_TAGS.has(child.tagName ?? '')))
    .map((child) => proseOf(child, skipLists))
    .join('');
  // A space keeps neighbouring cells and items from gluing into one URL.
  return BIDI_BLOCK_TAGS.has(tag) ? ` ${text} ` : text;
}

function isInlineContent(node: BidiHastNode): boolean {
  if (node.type === 'text') {
    return (node.value ?? '').trim().length > 0;
  }
  return node.type === 'element' && !BIDI_UNWRAPPABLE_TAGS.has(node.tagName ?? '');
}

/** Wraps each run of inline children in `<bdi dir>`, leaving blocks in place. */
function isolateInlineRuns(children: BidiHastNode[], direction: TextDirection): BidiHastNode[] {
  const result: BidiHastNode[] = [];
  let run: BidiHastNode[] | null = null;
  for (const child of children) {
    // Whitespace between two inline elements stays inside the open run.
    const joinsRun = isInlineContent(child) || (run !== null && child.type === 'text');
    if (!joinsRun) {
      run = null;
      result.push(child);
      continue;
    }
    if (run === null) {
      run = [];
      result.push({
        type: 'element',
        tagName: 'bdi',
        properties: { dir: direction },
        children: run,
      });
    }
    run.push(child);
  }
  return result;
}

function directionOf(node: BidiHastNode, tag: string): TextDirection | undefined {
  if (BIDI_CODE_TAGS.has(tag)) {
    return TextDirection.LTR;
  }
  if (BIDI_ISOLATE_TAGS.has(tag)) {
    const text = proseOf(node, false);
    return hasRtlLetter(text) ? resolveTextDirection(text) : TextDirection.LTR;
  }
  return BIDI_BLOCK_TAGS.has(tag) ? resolveTextDirection(proseOf(node, tag === 'li')) : undefined;
}

function visit(node: BidiHastNode, listDirection: TextDirection | undefined): void {
  // KaTeX lays out its own tree; it is kept left-to-right in the stylesheet.
  if (isFormula(node)) {
    return;
  }
  const tag = node.type === 'element' ? (node.tagName ?? '') : '';
  const direction = tag === '' ? undefined : directionOf(node, tag);
  // The marker follows the item's own `dir`. An item that reads the other way
  // than its list keeps the list's side (so every bullet stays in the padded
  // gutter) and carries its text direction on an inner isolate instead.
  const isOddItem =
    tag === 'li' &&
    direction !== undefined &&
    listDirection !== undefined &&
    direction !== listDirection;
  if (isOddItem) {
    node.children = isolateInlineRuns(node.children ?? [], direction);
  }
  const applied = isOddItem ? listDirection : direction;
  if (applied !== undefined) {
    node.properties = { ...node.properties, dir: applied };
  }
  const nextListDirection = BIDI_LIST_TAGS.has(tag) ? (direction ?? listDirection) : listDirection;
  for (const child of node.children ?? []) {
    // The isolate added above already has its direction.
    if (isOddItem && child.tagName === 'bdi') {
      for (const inner of child.children ?? []) {
        visit(inner, nextListDirection);
      }
      continue;
    }
    visit(child, nextListDirection);
  }
}

/**
 * rehype plugin: gives every block its own base direction and isolates code,
 * pure-Latin links and keys. Runs AFTER `rehype-sanitize`, so the only `dir`
 * values in the tree are the ones written here — the schema allows none from
 * model-written HTML.
 */
export function rehypeTextDirection(): (tree: BidiHastNode) => void {
  return (tree) => {
    visit(tree, undefined);
  };
}
