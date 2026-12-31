import {
  BARE_LINK_BOUNDARY_PATTERN,
  CJK_CHARACTER_PATTERN,
  UNPARSED_BOLD_PATTERN,
} from '@/constants/markdown-cjk.constants';
import type { MarkdownAstNode, MarkdownSourceFile } from '@/types/markdown.types';

/**
 * A link GFM made out of a bare address (not `<...>` or `[words](...)`), cut at the first
 * punctuation of the surrounding sentence. The rest goes back to being text.
 */
function trimBareLink(node: MarkdownAstNode, source: string): MarkdownAstNode[] {
  const start = node.position?.start.offset;
  const [label, extra] = node.children ?? [];
  const written = label?.value;
  if (start === undefined || written === undefined || extra !== undefined) {
    return [node];
  }
  const opener = source.charAt(start);
  const cut = written.search(BARE_LINK_BOUNDARY_PATTERN);
  if (opener === '[' || opener === '<' || cut <= 0 || node.url?.endsWith(written) !== true) {
    return [node];
  }
  return [
    {
      ...node,
      url: node.url.slice(0, node.url.length - (written.length - cut)),
      children: [{ type: 'text', value: written.slice(0, cut) }],
    },
    { type: 'text', value: written.slice(cut) },
  ];
}

/** Turns the `**words**` left in one text node into bold, when CJK text is why they were left. */
function boldText(node: MarkdownAstNode): MarkdownAstNode[] {
  const value = node.value ?? '';
  const parts: MarkdownAstNode[] = [];
  let last = 0;
  for (const match of value.matchAll(UNPARSED_BOLD_PATTERN)) {
    const [whole, words = ''] = match;
    const end = match.index + whole.length;
    const around = `${value.charAt(match.index - 1)}${words}${value.charAt(end)}`;
    if (!CJK_CHARACTER_PATTERN.test(around)) {
      continue;
    }
    if (match.index > last) {
      parts.push({ type: 'text', value: value.slice(last, match.index) });
    }
    parts.push({ type: 'strong', children: [{ type: 'text', value: words }] });
    last = end;
  }
  if (parts.length === 0) {
    return [node];
  }
  if (last < value.length) {
    parts.push({ type: 'text', value: value.slice(last) });
  }
  return parts;
}

function rewrite(node: MarkdownAstNode, source: string): void {
  if (node.children === undefined) {
    return;
  }
  node.children = node.children
    .flatMap((child) => (child.type === 'link' ? trimBareLink(child, source) : [child]))
    .flatMap((child) => {
      if (child.type === 'text') {
        return boldText(child);
      }
      rewrite(child, source);
      return [child];
    });
}

/**
 * remark plugin, after `remark-gfm`: bold beside Chinese, Japanese or Korean punctuation is bold, and
 * a bare web address stops where the sentence goes on. Code is never a text node, so it is untouched.
 */
export function remarkCjk(): (tree: MarkdownAstNode, file: MarkdownSourceFile) => void {
  return (tree, file) => {
    rewrite(tree, String(file.value));
  };
}
